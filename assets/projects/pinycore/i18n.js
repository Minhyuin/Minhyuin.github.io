/* English strings for projects/pinycore.html (merged into the main dictionary by assets/i18n.js).
 * The diagram itself uses the names from the source code, so it reads the same in both languages. */
window.MYUIN_EN_EXTRA = Object.assign(window.MYUIN_EN_EXTRA || {}, {
  "pc.meta.title": "PinyCore — Mingyuan Yu",
  "pc.meta.description": "PinyCore: the PIONEER team's embedded robot framework, with a clickable architecture diagram.",
  "pw.back": "All projects",
  "pw.footer.back": "Back to projects",
  "pc.tagline": "The PIONEER team's embedded robot framework: layered from the chip up to the application, running on FreeRTOS, with one shared foundation for every robot type.",

  "pc.arch.eyebrow": "Architecture",
  "pc.arch.title": "Click any box",
  "pc.map.label": "PinyCore architecture diagram",
  "pc.legend.rm": "RoboMaster only",

  "pc.overview.title": "Framework overview",
  "pc.overview.lead": "Only the parts every robot shares; each robot's own control logic goes in App.",
  "pc.idea.1.h": "Layered",
  "pc.idea.1.p": "A new controller board touches only SOC and Bsp.",
  "pc.idea.2.h": "Trimmed to fit",
  "pc.idea.2.p": "Features are ticked in Kconfig; the rest is not compiled.",
  "pc.idea.3.h": "Thread-safe",
  "pc.idea.3.p": "Tasks pass data through queues and event groups.",

  "pc.app.title": "Application layer",
  "pc.app.tabs": "App modules",
  "pc.app.lead": "Every 1 ms, AppManager calls the modules' registered callbacks in a fixed order.",
  "pc.app.chassis": "Mecanum, omni, wheel-legged or swerve chassis; each robot implements it in its own project.",
  "pc.app.gimbal": "Standard or Stacked gimbal, used the same way as the chassis.",
  "pc.app.power": "Keeps chassis power within the referee system's limit.",
  "pc.app.ui": "Draws the UI on the operator's client through the referee system.",

  "pc.bsp.title": "Board support",
  "pc.bsp.lead": "Wraps the HAL peripherals as singletons; modules register callbacks by handle and ID, and Bsp dispatches the interrupts.",

  "pc.ext.title": "Peripheral extensions",
  "pc.ext.tabs": "Extensions modules",
  "pc.ext.lead": "Device drivers: upper layers see objects such as “a motor” or “a remote”, not models or buses.",
  "pc.ext.motor": "One interface for every motor, covering five brands: DJI, DAMIAO, LK, MAITA and Unitree.",
  "pc.ext.rc": "Parsers for the DT7, ET08A and VT13 remotes.",
  "pc.ext.referee": "Reads match data from the RoboMaster referee system.",
  "pc.ext.supercap": "Talks to the supercapacitor power board.",
  "pc.ext.sensor": "BMI088 IMU driver feeding INS.",
  "pc.ext.led": "WS2812 / RGB light effects.",
  "pc.ext.buzzer": "A buzzer that plays notes.",

  "pc.soc.title": "Chip",
  "pc.soc.lead": "One folder per controller chip; Kconfig picks which one is used.",

  "pc.kernel.title": "Kernel",
  "pc.kernel.lead": "Built on FreeRTOS: a module class becomes a task by inheriting the Task template, and SystemView shows every task on a timeline.",

  "pc.comp.title": "System components",
  "pc.comp.tabs": "System components",
  "pc.comp.lead": "Shared services between the device layer and the application.",
  "pc.sys.cmd": "Turns input from the remote, the referee system and the debugger into commands for the modules.",
  "pc.sys.comm": "Moves data between a robot's controller boards.",
  "pc.sys.ins": "Estimates attitude from the IMU and publishes it to the modules that need it.",
  "pc.sys.daemons": "Watches the heap and task stacks; on a problem it logs and halts.",
  "pc.sys.sysid": "Identifies the gimbal's inertia and friction online for feed-forward compensation.",

  "pc.topic.title": "Publish–subscribe",
  "pc.topic.lead": "One publisher; each subscriber gets its own copy through its own queue.",

  "pc.utils.title": "Utilities",
  "pc.utils.tabs": "Utils",
  "pc.utils.lead": "Small tools any layer can use.",
  "pc.utils.fsm": "A state-machine framework; the chassis and gimbal state machines of the <a href=\"pinywheellegged.html\">wheel-legged infantry</a> are built on it.",
  "pc.utils.dwt": "Timestamps and microsecond delays from the core's cycle counter.",
  "pc.utils.fault": "Saves the CPU state on a HardFault, so the debugger shows where it failed.",
  "pc.utils.log": "Levelled logging over RTT or UART, plus VOFA+ frames for live plots.",
  "pc.utils.math": "Common control and filtering algorithms:",
  "pc.math.smc": "Sliding-mode control",
  "pc.math.filter": "Filters",
  "pc.math.matrix": "Matrix",
  "pc.utils.lazy": "Lets global objects wait until the HAL is up before they are constructed.",

  "pc.build.title": "Build & configuration",
  "pc.build.lead": "Features and the chip are picked in Kconfig; every PR is format-checked, tested and built automatically.",
  "pc.build.s1": "Tick features, or apply a preset",
  "pc.build.s2": "Selects the chip, sources and libraries",
  "pc.build.s3": "Compiles the firmware",
  "pc.build.s4": "Flashing and debugging",

  "pc.example.kicker": "Example",
  "pc.example.title": "Building the wheel-legged infantry on PinyCore",
  "pc.example.lead": "Two controller boards share one codebase, and each enables only the modules it owns.",
  "pc.board.g": "Gimbal board",
  "pc.board.g1": "Gimbal · vision",
  "pc.board.g2": "Launcher",
  "pc.board.g3": "Remote",
  "pc.board.c": "Chassis board",
  "pc.board.c1": "Wheel-legged chassis",
  "pc.board.c2": "Loader",
  "pc.board.c3": "Power control · supercap · UI",
  "pc.wire.r": "chassis control<br>launcher control<br>gimbal state",
  "pc.wire.l": "referee data<br>chassis state<br>launch strategy",
  "pc.board.common": "Same on both: STM32H723 · FreeRTOS · INS · Comm · Daemons",
  "pc.example.cta": "View the PinyWheellegged project page",
  "pc.example.first": "The first robot built on PinyCore: Shrimp Infantry"
});

/* Chinese for elements whose HTML source is English (meta description / social tags). */
window.MYUIN_ZH_EXTRA = Object.assign(window.MYUIN_ZH_EXTRA || {}, {
  "pc.meta.description": "PinyCore：PIONEER 战队的嵌入式机器人框架，附可点击的架构图。"
});
