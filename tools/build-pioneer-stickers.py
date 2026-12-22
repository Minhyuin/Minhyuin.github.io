#!/usr/bin/env python3
"""Rebuild the PIONEER pixel stickers used by the #projects crowd on the home page.

Source: page 3 (section 2.1 "像素图案") of the team's 21-season merchandise notes
(21赛季周边文创_综合说明.pdf). That page is one 1280x914 RGB raster in which the pixel art was
resampled by a non-integer factor (one art pixel ≈ 5.714 px, the wordmark ≈ 6.5 px), so a plain crop
is blurry. For every sprite this script:

  1. finds the tight bounds of the non-white content inside a hand-picked box;
  2. fits the grid (one period for x and y, separate phases) so grid lines sit on the colour edges;
  3. samples the median colour of the 3x3 core of every cell (skips the blurred cell borders);
  4. snaps all cells of all sprites to one shared palette (frequency-ordered greedy clustering
     + median refinement, so the original flat colours come back exactly once);
  5. makes white connected to the outside transparent, and turns the rest into a die-cut sticker:
     a rounded 2-cell sticker-white margin, holes filled, plus a 1-cell soft shadow under it;
  6. writes 1 px = 1 art pixel indexed PNGs (render them with image-rendering: pixelated).

Requirements (temporary tooling, NOT needed by the site at run time): python3 + numpy.

Usage:
    swift tools/pdf-page-image.swift 21赛季周边文创_综合说明.pdf 3 /tmp/page3.ppm
    python3 tools/build-pioneer-stickers.py /tmp/page3.ppm assets/stickers
"""
import os
import struct
import sys
import zlib

import numpy as np

SRC, OUT = sys.argv[1], sys.argv[2]

# name -> search box (x0, y0, x1, y1) in the 1280x914 page-3 image, and the grid period search range
SPRITES = [
    ('robot-1', (110, 685, 320, 895), (5.6, 5.85)),       # No.1 hero
    ('robot-2', (345, 685, 550, 895), (5.6, 5.85)),       # No.2 engineer
    ('robot-3', (585, 685, 775, 895), (5.6, 5.85)),       # No.3 standard
    ('robot-sentry', (805, 685, 995, 895), (5.6, 5.85)),  # sentry
    ('robot-dart', (1020, 685, 1210, 895), (5.6, 5.85)),  # dart + launcher
    ('emblem', (45, 445, 240, 640), (5.6, 5.85)),         # flame-and-claw emblem, coarse pixel version
    ('wordmark', (615, 290, 1015, 400), (6.2, 6.7)),      # boxed PIONEER wordmark
]
STICKER_WHITE = (234, 231, 220)   # warm off-white (the site's dark-theme text colour #EAE7DC): softer on the dark panel
WHITE_T = 232                     # min channel above which a cell is white paper
CLUSTER_T = 14.0                  # RGB distance that still counts as the same palette colour
BORDER = 2.3                      # die-cut margin radius, in art pixels
SHADOW_ALPHA = 72                 # 1-cell shadow under the sticker (black, ~28 %)


def read_ppm(path):
    with open(path, 'rb') as f:
        data = f.read()
    parts = data.split(b'\n', 3)
    assert parts[0] == b'P6' and parts[2] == b'255'
    w, h = map(int, parts[1].split())
    return np.frombuffer(parts[3][:w * h * 3], np.uint8).reshape(h, w, 3).astype(np.float32)


def png_chunk(tag, body):
    return struct.pack('>I', len(body)) + tag + body + struct.pack('>I', zlib.crc32(tag + body) & 0xFFFFFFFF)


def write_indexed_png(path, idx, palette, alpha):
    h, w = idx.shape
    depth = next(d for d in (1, 2, 4, 8) if len(palette) <= (1 << d))
    per = 8 // depth
    rows = []
    for y in range(h):
        row = np.concatenate([idx[y], np.zeros((-w) % per, np.uint8)]).reshape(-1, per).astype(np.uint16)
        packed = np.zeros(row.shape[0], np.uint16)
        for i in range(per):
            packed = (packed << depth) | row[:, i]
        rows.append(b'\x00' + packed.astype(np.uint8).tobytes())
    trns = bytes(alpha).rstrip(b'\xff')
    data = (b'\x89PNG\r\n\x1a\n'
            + png_chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, depth, 3, 0, 0, 0))
            + png_chunk(b'PLTE', b''.join(struct.pack('BBB', *c) for c in palette))
            + (png_chunk(b'tRNS', trns) if trns else b'')
            + png_chunk(b'IDAT', zlib.compress(b''.join(rows), 9))
            + png_chunk(b'IEND', b''))
    with open(path, 'wb') as f:
        f.write(data)
    return len(data)


def edge_profile(a, axis):
    return np.abs(np.diff(a, axis=axis)).sum(axis=2).sum(axis=1 - axis)


def grid_score(profile, p, ph):
    pos = np.arange(len(profile)) + 1.0          # boundary between pixel i and i+1
    r = np.mod(pos - ph, p)
    w = np.clip(1.0 - np.minimum(r, p - r) / 0.6, 0, None)
    return (profile * w).sum() / profile.sum()


def fit_phase(profile, p):
    return max((grid_score(profile, p, ph), ph) for ph in np.arange(0, p, 0.02))


def sample_cells(img, box, prange):
    x0, y0, x1, y1 = box
    ys, xs = np.nonzero(img[y0:y1, x0:x1].min(axis=2) < 235)
    bx0, bx1, by0, by1 = xs.min() + x0, xs.max() + x0 + 1, ys.min() + y0, ys.max() + y0 + 1
    tx0, ty0 = bx0 - 2, by0 - 2
    tight = img[ty0:by1 + 2, tx0:bx1 + 2]
    profx, profy = edge_profile(tight, 1), edge_profile(tight, 0)
    best = None
    for p in np.arange(prange[0], prange[1], 0.004):
        (sx, phx), (sy, phy) = fit_phase(profx, p), fit_phase(profy, p)
        if best is None or sx + sy > best[0]:
            best = (sx + sy, p, phx, phy)
    _, p, phx, phy = best
    ox, oy = tx0 + phx, ty0 + phy
    kx0, kx1 = int(np.floor((bx0 - ox) / p + 0.3)), int(np.ceil((bx1 - ox) / p - 0.3))
    ky0, ky1 = int(np.floor((by0 - oy) / p + 0.3)), int(np.ceil((by1 - oy) / p - 0.3))
    W, H = kx1 - kx0 + 2, ky1 - ky0 + 2            # one spare (white) cell all round
    cells = np.zeros((H, W, 3), np.float32)
    for cy in range(H):
        for cx in range(W):
            ix = int(round(ox + (kx0 - 1 + cx + 0.5) * p - 0.5))
            iy = int(round(oy + (ky0 - 1 + cy + 0.5) * p - 0.5))
            cells[cy, cx] = np.median(img[iy - 1:iy + 2, ix - 1:ix + 2].reshape(-1, 3), axis=0)
    return cells, p


def build_palette(all_cells):
    q = np.round(all_cells / 4) * 4
    uniq, counts = np.unique(q, axis=0, return_counts=True)
    centers = []
    for i in np.argsort(-counts):
        c = uniq[i]
        if not centers or np.sqrt(((np.array(centers) - c) ** 2).sum(axis=1)).min() >= CLUSTER_T:
            centers.append(c)
    centers = np.array(centers, np.float32)
    for _ in range(3):
        lab = ((all_cells[:, None, :] - centers[None]) ** 2).sum(axis=2).argmin(axis=1)
        centers = np.array([np.median(all_cells[lab == k], axis=0) if (lab == k).any() else centers[k]
                            for k in range(len(centers))], np.float32)
    return centers


def flood_from_border(mask):
    h, w = mask.shape
    seen = np.zeros_like(mask)
    stack = [(y, x) for y in range(h) for x in (0, w - 1)] + [(y, x) for x in range(w) for y in (0, h - 1)]
    while stack:
        y, x = stack.pop()
        if 0 <= y < h and 0 <= x < w and mask[y, x] and not seen[y, x]:
            seen[y, x] = True
            stack += [(y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)]
    return seen


def dilate(mask, r):
    h, w = mask.shape
    out = mask.copy()
    rr = int(np.ceil(r))
    for dy in range(-rr, rr + 1):
        for dx in range(-rr, rr + 1):
            if dy * dy + dx * dx > r * r:
                continue
            sh = np.zeros_like(mask)
            sh[max(0, dy):min(h, h + dy), max(0, dx):min(w, w + dx)] = \
                mask[max(0, -dy):min(h, h - dy), max(0, -dx):min(w, w - dx)]
            out |= sh
    return out


def main():
    img = read_ppm(SRC)
    assert img.shape[:2] == (914, 1280), 'expected the 1280x914 image of page 3'
    sampled = {name: sample_cells(img, box, pr) for name, box, pr in SPRITES}
    centers = build_palette(np.concatenate([c.reshape(-1, 3) for c, _ in sampled.values()]))
    os.makedirs(OUT, exist_ok=True)
    for name, _, _ in SPRITES:
        cells, period = sampled[name]
        h, w, _ = cells.shape
        col = centers[((cells.reshape(-1, 3)[:, None] - centers[None]) ** 2).sum(axis=2).argmin(axis=1)]
        col = np.round(col).reshape(h, w, 3)
        art = ~flood_from_border(col.min(axis=2) >= WHITE_T)
        ys, xs = np.nonzero(art)
        pad = int(np.ceil(BORDER)) + 2
        crop_c = col[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
        crop_a = art[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
        H, W = crop_a.shape[0] + 2 * pad, crop_a.shape[1] + 2 * pad
        rgb = np.zeros((H, W, 3), np.float32)
        amask = np.zeros((H, W), bool)
        rgb[pad:H - pad, pad:W - pad] = crop_c
        amask[pad:H - pad, pad:W - pad] = crop_a
        rgb[amask & (rgb.min(axis=2) >= WHITE_T)] = STICKER_WHITE     # enclosed paper
        sticker = dilate(amask, BORDER)
        sticker |= ~flood_from_border(~sticker) & ~sticker             # fill holes
        rgb[sticker & ~amask] = STICKER_WHITE
        shadow = np.zeros_like(sticker)
        shadow[1:] = sticker[:-1]
        shadow &= ~sticker
        ys, xs = np.nonzero(sticker | shadow)
        sl = (slice(ys.min(), ys.max() + 1), slice(xs.min(), xs.max() + 1))
        rgb, sticker, shadow = rgb[sl], sticker[sl], shadow[sl]
        palette, alpha, lut = [(0, 0, 0), (0, 0, 0)], [0, SHADOW_ALPHA], {}
        idx = np.zeros(sticker.shape, np.uint8)
        idx[shadow] = 1
        for y, x in zip(*np.nonzero(sticker)):
            c = tuple(int(v) for v in rgb[y, x])
            if c not in lut:
                lut[c] = len(palette)
                palette.append(c)
                alpha.append(255)
            idx[y, x] = lut[c]
        size = write_indexed_png(os.path.join(OUT, name + '.png'), idx, palette, alpha)
        print(f'{name:13s} {idx.shape[1]:3d}x{idx.shape[0]:<3d} grid {period:.3f}px '
              f'colours {len(palette) - 2:2d}  {size} bytes')


if __name__ == '__main__':
    main()
