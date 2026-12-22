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
| Page item | Source |
| --- | --- |
| Overview: purpose, "only shared code, robot logic lives in App" | `README.md` / `README.zh-CN.md` |
| Overview: design ideas (abstraction via SoC + BSP, Kconfig, thread safety) | `.docs/profile.md` |
| Overview: C++23 / C11, FreeRTOS, STM32 HAL | `AGENTS.md` |
| Start-up sequence | `Src/Common/Soc/*/hal/Core/Src/main.c` (`initPinyCore()`), `Src/PinyCore.cpp` |
| App: AppTask, schedule(), 1 tick delay | `Src/App/AppManager.{hpp,cpp}`, `Src/Config/FreeRTOSConfig.h` (tick 1000 Hz) |
| Chassis / gimbal types, empty slots | `Src/App/RobotModules/{Chassis,Gimbal}/Kconfig`, empty `Actuators/*` files, `Src/App/CMakeLists.txt` |
| PowerCtrl | `Src/App/RobotModules/Chassis/PowerCtrl/README.zh-CN.md`, its `Kconfig` (RLS option) |
| UI | `Src/App/UI/README.zh-CN.md` |
| Cmd (event bits, handlers, message bus of queues) | `Src/System/Cmd/README.zh-CN.md`, `Cmd.{hpp,cpp}` (CmdTask) |
| Comm (100 Hz default, ISR → queue) | `Src/System/Comm/README.zh-CN.md` |
| INS (BMI088, calibration, DCM, publishes `insTopic`) | `Src/System/INS/README.zh-CN.md`, `INS.{hpp,cpp}`, `Topic/TopicRouter.hpp` |
| Topic (queue per subscriber, publish never waits: `xQueueSend(…, 0)`) | `Src/System/Topic/Topic.hpp` |
| Topic example (Gimbal depth 4, Bipedal depth 2) | firmware `Src/App/RobotModules/Gimbal/Gimbal.hpp`, `Chassis/Actuators/Bipedal/Bipedal.cpp` |
| Daemons (200 Hz, heap watch, malloc-failed / stack-overflow hooks) | `Src/System/Daemons/Daemons.{hpp,cpp}` |
| Identification | `Src/System/Identification/README.zh-CN.md` |
| Motor: IMotor commands, MotorTask 1000 Hz, 5 brands / 19 models, CAN / FDCAN / RS485 | `Src/Common/Extensions/Motor/Core/**`, `Motor/Kconfig` |
| RemoteControl (DT7, ET08A, VT13, sets an event bit for Cmd) | `Src/Common/Extensions/RemoteControl/`, Cmd README data flow |
| Referee | `Src/Common/Extensions/Referee/README.zh-CN.md` |
| SuperCap (200 Hz default, command / feedback fields) | `Src/Common/Extensions/SuperCap/README.zh-CN.md`, `SuperCapMsg.hpp` |
| Sensor (BMI088 over SPI) | `Src/Common/Extensions/Sensor/` |
| LED (WS2812 / RGB, PWM or SPI + DMA, LEDTask) | `Src/Common/Extensions/LED/` |
| Buzzer (BuzzerTask, start-up tune) | `Src/Common/Extensions/buzzer/`, `BuzzerNote.hpp` (`PinyCore[]`), `AppManager.cpp` |
| Bsp (singletons via CRTP, registerCallback) | `Src/Common/Bsp/README.md`, `Bsp_can.hpp` |
| SOC (three chips, hal / link.ld / debug, -mcpu / FPU / linker script, HAL fetched from ST) | `Src/Common/Soc/CMakeLists.txt`, `Soc/Kconfig`, `Soc/<chip>/`, `stm32h723vgtx/Soc.hpp` |
| Kernel (Task<> CRTP template, static tasks, priority bands, task list) | `Src/Common/Kernel/Task.hpp`, every `Task("…", TaskPriority_e::…)` in `Src/` |
| DWT (cycle counter, µs delay, HAL_Delay redirected) | `Src/Utils/Dwt/Dwt.{hpp,cpp}` |
| Other Utils | `Src/Utils/**` READMEs and headers; placeholders (Ballistic, Cordic, OLS, Ramp, Riccati) are not listed |
| Build flow | `tools/Kconfig/Kconfig.cmake`, `tools/script/Kconfig2h.py`, `tools/cmake/FindLib/*`, README requirements and debug list |
| CI / CD / release | `.github/workflows/{ci,cd,release}.yml` |
| Example robot: modules, `mconfig` / `sconfig`, master / slave split, FDCAN packets | firmware `Src/App/AppManager.cpp`, `mconfig`, `sconfig`, `Src/App/RobotModules/Gimbal/Actuators/Standard/Standard.{hpp,cpp}` |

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
The comic look uses system fonts only (Comic Sans MS / Chalkboard SE for Latin text; Chinese falls back to
LXGW WenKai, which the site already loads). No font file or CDN was added for this page.
