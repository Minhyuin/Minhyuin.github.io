# Shrimp Infantry page — sources

## Photos
Supplied by 老大 (originals stay outside the repository). Each was cropped, scaled and re-encoded as sRGB JPEG; all
EXIF / GPS / IPTC / ICC segments were removed. Crops are `x y w h` in pixels of the upright original.

| File | Original | Crop | Notes |
| --- | --- | --- | --- |
| `robot-front.jpg` (1200x1079) | `微信图片_20250321214539.jpg` | 0 790 2080 1870 | people in the background cropped out; QR sticker at 671 1650 56 56 replaced by one flat colour |
| `robot-arena.jpg` (960x720) | `微信图片_20250321214721.jpg` | 710 497 2415 1811 | most of a second robot cropped out; sponsor sticker on the robot blurred |
| `gimbal-close-up.jpg` (960x720) | `微信图片_20250321214642.jpg` | 300 460 1780 1335 | QR sticker cropped out |
| `robot-side.jpg` (960x720) | `1510d5faf8002c1723566381bee3de6e.jpg` | 0 68 1592 1194 | |

The photos may predate the firmware, so the page neither dates them nor says they show PinyCore running.

## Text
Firmware: <https://github.com/Minhyuin/2026_Shrimp_Infantry>, `master` at `e28765f`; paths are relative to it.

| Claim | Source |
| --- | --- |
| RoboMaster 2025, No. 3; role | 老大 |
| Two boards, both STM32F407; gimbal + booster on one, chassis + loader on the other | `mconfig` / `sconfig` (`TARGET_MASTER` / `TARGET_SLAVE`), `Src/App/AppManager.cpp` |
| Gimbal board sends chassis and loader commands over CAN | `Src/App/RobotModules/Gimbal/Actuators/Standard/Standard.cpp`, `Src/System/Comm/PacketImpl.hpp` |
| Gimbal: two axes, follows the remote or vision | `Standard.hpp`, `State/RunState.hpp`, `State/AutoState.hpp`, `Gimbal/Vision/*` |
| Chassis: four omni wheels, turns with the gimbal or spins while moving | `Chassis/Actuators/Omni/Omni.cpp`, `State/IdleState.hpp`, `State/SpinState.hpp` |
| Loader: single / continuous, clears jams | `ArmorLoader/Actuators/Dial/State/{Single,Auto,Block}State.hpp` |
| Booster: two friction wheels | `ArmorBooster/Actuators/DualFric/DualFric.cpp` |
| PinyCore parts used: Motor, RemoteControl, Comm, INS, FSM, FreeRTOS | includes and config options in the files above |

## 3D model
`robot-meshes.bin` (3.06 MB, about 349k triangles, 20 meshes) is a decimated copy of the robot's CAD export: URDF + 7 STL
files (about 500 MB, SolidWorks-to-URDF), supplied by 老大 and kept outside the repository. Rebuild:

    venv/bin/python -I tools/prepare-shrimp-meshes.py <export dir> assets/projects/shrimp/robot-meshes.bin <outlines.json>

- Joint origins, axes and the pitch limits (-0.35 to 0.3 rad) are the URDF's. The assembled model matches the photos in
  heading and proportions.
- The four wheel STLs are the same wheel turned by 0 / 90 / 180 degrees (vertex deviation below 0.001 mm), so one is stored.
- Removed: lettering and labels (flat bodies thinner than 0.75 mm), screws and wires under 6 mm, roller bearings.
- `<outlines.json>` holds the side-view outlines used by the static SVG in `projects/shrimp.html`.
- Not in the CAD: the honeycomb cover behind the gimbal, the number stickers and the cables seen in the photos.
- Colours are lighter than the real, all-black robot so that the parts can be told apart.
- Idle motion is illustrative: the chassis sways with the wheels rolling along, the gimbal keeps its heading.

### Motors
Models and counts come from the firmware. The URDF has no motor links, so every position is inferred from the CAD shape.

| Motor | Firmware | Body in the CAD |
| --- | --- | --- |
| 4x DJI M3508 | `Chassis/Actuators/Omni/Omni.cpp` | 42 mm body and gearbox in the middle of each wheel |
| 1x DJI GM6020, yaw | `Gimbal/Actuators/Standard/Standard.cpp` | 66.7 mm body in `base_link` at (80, 0) mm, with a belt pulley on top |
| 1x DJI M2006, loader | `ArmorLoader/Actuators/Dial/Dial.cpp` | 24 mm body with its mount in `base_link` at (0, 70) mm, gear next to the dial |
| 1x DAMIAO DM4310, pitch | `Gimbal/Actuators/Standard/Standard.cpp` | 57 mm body in `yaw`, crank and link rod to the pitch frame |
| 2x DAMIAO DM3519, friction | `ArmorBooster/Actuators/DualFric/DualFric.cpp` | the pair of 42 mm bodies inside the friction wheels |

The timing belt and the pitch linkage in the text are read from the CAD as well.
