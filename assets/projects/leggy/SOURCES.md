# Leggy page — sources

Photo and clips were supplied by 老大 (originals stay outside the repository). Crops are `x y w h` in pixels of the
original. No person is in any published frame; nothing was painted out or generated.

## Photo

| File | Original | Crop | Notes |
| --- | --- | --- | --- |
| `portrait.jpg` (1000x750) | `_MG_2240.JPG` | 860 640 4080 3060 | sRGB JPEG, all EXIF / GPS / IPTC / ICC removed; handwriting on five paper labels, one motor marking and one module label blurred |

## Clips
H.264 (yuv420p, moov first), no audio track, no metadata, creation dates zeroed, timestamps start at 0, original frame timing, about 430–700 kbps. Each has a
`-poster.jpg` taken from the clip. Times are seconds in the original.

| File | Original | Time | Crop | Size | Notes |
| --- | --- | --- | --- | --- | --- |
| `clip-jump-step` | `跳台阶.mp4` | 0.4–2.9 | 320 40 960 540 | 640x360 | brand names on the cardboard boxes blurred |
| `clip-hop` | `原地跳.mp4` | 11.8–14.8 | 380 180 1200 675 | 640x360 | HDR (HLG) converted to BT.709 |
| `clip-drop` | `高处掉落.mp4` | 1.3–4.1 | 96 50 864 486 | 640x360 | |
| `clip-stairs` | `下连续台阶.mp4` | 5.2–9.7 | 0 2 960 540 | 640x360 | |
| `clip-bricks` | `崎岖路面.mp4` | 14.0–18.7 | 0 2 960 540 | 640x360 | |
| `clip-tunnel` | `过洞.mp4` | 5.0–8.5 | 0 0 1280 720 | 640x360 | |
| `clip-self-right` | `极限自启.mp4` | 15.3–19.35 | 190 112 672 378 | 640x360 | starts after the robot has tipped over; street in the background cropped out |
| `clip-grip` | `抗打滑.mp4` | 0–4.6 | 0 2 960 540 | 640x360 | |
| `clip-uneven` | `高低腿.mp4` | 2.3–5.2 | 450 142 512 288 | 512x288 | brand name on a box behind the robot blurred |
| `clip-slope` | `下崎岖山地.mp4` | 10.4–15.75 | 228 228 864 486 | 640x360 | top of the slope cropped out |
| `clip-spin` | `原地小陀螺.mp4` | 0.1–4.9 | 336 270 640 360 | 640x360 | background and signs cropped out |
| `clip-dance` | `跳舞.mp4` | 4.5–8.2 | 460 122 576 324 | 576x324 | road and cone lettering cropped out |

## Text
- Clip captions: the original file names plus what is visible in the clip.
- Five-bar legs; STM32H723, C, LQR and VMC on the home card: README of <https://github.com/Minhyuin/Leggy>.
- Role: wording confirmed by 老大.

## Shared code
Clip layout and playback come from `assets/projects/pinywheellegged/media.css` and `media.js`. Changing
those files also changes this page.
