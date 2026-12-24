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
| RoboMaster 2025, No. 3; first real robot built on PinyCore; role | 老大 |
| Two boards, both STM32F407; gimbal + booster on one, chassis + loader on the other | `mconfig` / `sconfig` (`TARGET_MASTER` / `TARGET_SLAVE`), `Src/App/AppManager.cpp` |
| Gimbal board sends chassis and loader commands over CAN | `Src/App/RobotModules/Gimbal/Actuators/Standard/Standard.cpp`, `Src/System/Comm/PacketImpl.hpp` |
| Gimbal: two axes, follows the remote or vision | `Standard.hpp`, `State/RunState.hpp`, `State/AutoState.hpp`, `Gimbal/Vision/*` |
| Chassis: four omni wheels, turns with the gimbal or spins while moving | `Chassis/Actuators/Omni/Omni.cpp`, `State/IdleState.hpp`, `State/SpinState.hpp` |
| Loader: single / continuous, clears jams | `ArmorLoader/Actuators/Dial/State/{Single,Auto,Block}State.hpp` |
| Booster: two friction wheels | `ArmorBooster/Actuators/DualFric/DualFric.cpp` |
| PinyCore parts used: Motor, RemoteControl, Comm, INS, FSM, FreeRTOS | includes and config options in the files above |
