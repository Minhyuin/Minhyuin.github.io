# PIONEER pixel stickers — sources and rebuild notes

Background crowd of the home page's `#projects` panel (`assets/pixel-crowd.js` / `assets/pixel-crowd.css`).
The art belongs to the SCNU PIONEER robotics team (派霓工业 merchandise, 21 season).

| File | Content |
| --- | --- |
| `robot-1.png` | No.1 hero robot |
| `robot-2.png` | No.2 engineer robot |
| `robot-3.png` | No.3 standard robot |
| `robot-sentry.png` | sentry robot |
| `robot-dart.png` | dart and its launcher |
| `emblem.png` | flame-and-claw team emblem (the coarse pixel version) |
| `wordmark.png` | boxed pixel PIONEER wordmark |

## Origin
- `21赛季周边文创_综合说明.pdf`, page 3 (section 2.1 像素图案). The page is one 1280×914 RGB raster;
  the sprites are its bottom row (five robots), the lower-left emblem and the boxed wordmark.
  Page 6 (2.4 贴纸, the A5 sticker sheet) is the look reference for the die-cut white margin.
- Not used: the ROBO MASTER logo blocks and the voxel hexagon renders on the same page.

## How they were made
1. `swift tools/pdf-page-image.swift <pdf> 3 page3.ppm` dumps the page's image stream untouched (CoreGraphics).
2. `python3 tools/build-pioneer-stickers.py page3.ppm assets/stickers` (needs numpy):
   the collage was resampled by a non-integer factor (one art pixel ≈ 5.714 px, wordmark ≈ 6.5 px), so the
   script fits each sprite's pixel grid to the colour edges, samples the centre of every cell, snaps all cells
   to one shared 16-colour palette, makes the outside white transparent and adds a rounded 2-cell sticker
   margin (warm off-white `#EAE7DC`, holes filled) plus a 1-cell soft shadow.
3. Output is 1 px = 1 art pixel, indexed PNG, about 0.2–0.5 KB each. Render with `image-rendering: pixelated`.
