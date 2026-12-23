# PinyCore page — sources

Everything on `projects/pinycore.html` and on the PinyCore card of the home page comes from the public repository
or from the PinyWheellegged firmware. Nothing is taken from elsewhere.

## Repositories read
- Framework: <https://github.com/SCNU-PIONEER/PinyCore>, branch `master`, commit `6499485` (2026-11-04),
  cloned with full history into the gitignored `tmp/pinycore-src/repo`.
- Worked example: the PinyWheellegged firmware (`2026_zzWheellegged_No2_Infantry`), the same tree with the
  application layer filled in; read only.

## Diagram layout
The diagram follows an architecture sketch 老大 supplied (rows App / Common / System / Utils, a PinyCore band on top,
Common split into Bsp / Extensions / SOC, System into Components / Topic, a build system with cmake / Kconfig / python,
and an arrow from Topic's Pub-Sub to FreeRTOS). Each box was then checked against the repository:
- Kept as drawn, verified in `Src/`: AppManager; Bsp CAN DMA PWM SPI TIM UART (+ USB, also in `Src/Common/Bsp`);
  Extensions Motor, Referee, SuperCap, Sensor, buzzer, WS2812 (inside `Extensions/LED/Driver/WS2812`), DT7 (inside
  `RemoteControl`); SOC hal, link.ld (+ debug, `Soc/<chip>/debug/launch_*.json`); Cmd, INS; Topic; Utils FSM, DWT,
  HardFault, Log (VOFA+ frames are part of Log), Mathematica.
- Moved: FreeRTOS sits in its own Kernel box, because the wrapper lives in `Src/Common/Kernel` and the config in
  `Src/Config/FreeRTOSConfig.h`, not under `Src/Common/Soc`.
- Added because they exist in the repository but were not in the sketch: Comm, Daemons, Identification (System);
  PowerCtrl, UI (App); Lazy (Utils).
- Left out because the public repository has no implementation: arm, shooter, Nav, Vision, MiniPC (empty folder).
  The gimbal slot is kept because its Kconfig choices exist and the firmware implements it.
- The cylinder labels are the build tools: CMake, Kconfig (`tools/Kconfig`), Python (`tools/script/Kconfig2h.py`).

## Cards → where each claim comes from
The copy was cut down to one short sentence per module (2026-12-23, at 老大's request); each remaining claim maps to:

| Page item | Source |
| --- | --- |
| Overview: only shared code, robot logic lives in App | `README.md` / `README.zh-CN.md` |
| Overview: layered (SoC + BSP), Kconfig trimming, queues / event groups | `.docs/profile.md`, `Src/System/Cmd/README.zh-CN.md` |
| App: AppManager calls registered callbacks every 1 ms in a fixed order | `Src/App/AppManager.{hpp,cpp}`, `Src/Config/FreeRTOSConfig.h` (tick 1000 Hz) |
| Chassis / gimbal types, implemented per robot | `Src/App/RobotModules/{Chassis,Gimbal}/Kconfig`, empty `Actuators/*` files |
| PowerCtrl (referee power limit) | `Src/App/RobotModules/Chassis/PowerCtrl/README.zh-CN.md` |
| UI (drawn through the referee system) | `Src/App/UI/README.zh-CN.md` |
| Bsp (singletons, callbacks by handle and ID) and the code line | `Src/Common/Bsp/README.md`, `Bsp_can.hpp` |
| Extensions: Motor (one interface, five brands) | `Src/Common/Extensions/Motor/Core/**`, `Motor/Kconfig` |
| RemoteControl (DT7, ET08A, VT13) | `Src/Common/Extensions/RemoteControl/` |
| Referee, SuperCap | `Src/Common/Extensions/{Referee,SuperCap}/README.zh-CN.md` |
| Sensor (BMI088, feeds INS) | `Src/Common/Extensions/Sensor/`, `Src/System/INS/` |
| LED (WS2812 / RGB), Buzzer (notes) | `Src/Common/Extensions/LED/`, `Src/Common/Extensions/buzzer/` |
| SOC (one folder per chip, chosen in Kconfig; chip and core list) | `Src/Common/Soc/Kconfig`, `Soc/<chip>/`, `Soc/CMakeLists.txt` |
| Kernel (FreeRTOS, Task template, SystemView) | `Src/Common/Kernel/Task.hpp`, `Src/PinyCore.cpp` (SystemView start-up) |
| Cmd (remote / referee / RTT input → commands) | `Src/System/Cmd/README.zh-CN.md` |
| Comm (data between boards) | `Src/System/Comm/README.zh-CN.md` |
| INS (attitude from the IMU, published to a Topic) | `Src/System/INS/INS.{hpp,cpp}`, `Topic/TopicRouter.hpp` |
| Daemons (heap and stack watch, log and halt) | `Src/System/Daemons/Daemons.{hpp,cpp}` |
| Identification (gimbal inertia and friction, feed-forward) | `Src/System/Identification/README.zh-CN.md` |
| Topic (one publisher, a queue per subscriber; Publisher / Topic / Subscriber) | `Src/System/Topic/Topic.hpp` |
| Utils (FSM, DWT, HardFault, Log + VOFA+, Mathematica list, Lazy) | `Src/Utils/**` READMEs and headers; placeholders (Ballistic, Cordic, OLS, Ramp, Riccati) are not listed |
| FSM used by the wheel-legged chassis and gimbal | firmware `Src/App/RobotModules/{Chassis,Gimbal}/` |
| Build flow (menuconfig → CMake → arm-none-eabi-gcc → OpenOCD / J-Link) | `tools/Kconfig/Kconfig.cmake`, `tools/cmake/**`, README requirements and debug list |
| CI (format check, unit tests, full build on every PR) | `.github/workflows/ci.yml` |
| Example robot: two boards, modules per board, CAN/FDCAN packets, shared parts | firmware `Src/App/AppManager.cpp`, `mconfig`, `sconfig`, `Src/App/RobotModules/Gimbal/Actuators/Standard/Standard.{hpp,cpp}` |

## "RoboMaster only" markers
Only modules that exist for RoboMaster rules are marked: the referee-system parser, the client UI drawn through it,
the supercapacitor board and chassis power control (which works from the referee power limit). The repository
description says the top layer is designed for RM; the README says the framework is not limited to RM.

## Role wording
The home card says 「我负责：框架架构设计 · 核心模块开发」. Per 老大, he took part in the design and development
across the framework together with the team, including parts committed by others; the wording is his to adjust.
Other contributors are not named.

## Home-card picture
`index.html` draws a small version of the same diagram as inline SVG (no image file).

## Fonts
The comic look uses the site-wide self-hosted Comic Neue (`--font-comic` in `assets/site.css`, files and licence in
`assets/fonts/`); Comic Sans MS / Chalkboard SE are only fallbacks. Chinese falls back to LXGW WenKai, which the site
already loads. No CDN was added for this page.
