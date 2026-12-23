# PinyWheellegged 3D model — sources and rebuild notes

`robot-meshes.bin` (≈3.1 MB, ~350k triangles, 35 meshes) is the only geometry the page loads. It is a decimated
copy of the robot CAD, not the original files.

## Origin
- URDF + STL meshes: `wheelleg_v3` in the PinyWheellegged project repository
  (`assets/urdf/wheelleg_v3`, files `urdf/wheelleg_v3_loop_closed.urdf` and `meshes/*.STL`; the `main/` and
  `thesis-slope-speed-matched-v1/` copies are byte-identical).
  They are a SolidWorks-to-URDF export (sw_urdf_exporter 1.6.0) of the chassis assembly
  `11.12-V3-新底盘框架轮腿.SLDASM`. The CAD itself carries no "No.2" label; it belongs to the repository
  whose firmware is `2026_zzWheellegged_No2_Infantry`.
- Original size: ≈80 MB of STL (base_link alone 1 M triangles).

## What the prep script does (`tools/prepare-pinywheellegged-meshes.py`)
1. Welds the STL vertices and splits `base_link`, `gimbal_yaw_link`, `gimbal_pitch_link` into groups by connected
   component (so no group boundary cuts through a surface): main frame, hip-axis motors (leg part), other chassis
   parts, flat plates, small hardware. Components smaller than 3–6 mm (bolts, nuts, wire ends) are dropped.
2. Simplification with meshoptimizer's quadric edge-collapse simplifier (sparse mode, loose error limit so the
   triangle budget decides). Budgets: frame 34k, hip 12k, parts 22k, small 8k, plates 8k; gimbal yaw 24k + 2k,
   pitch 60k + 14k; rear1 full (5k), rear2 14k; wheel 22k per side (tyre ≈1.9k, hub motor ≈14.6k, rest of hub ≈5.5k); small front links and
   springs untouched.
3. The wheel is simplified as ONE mesh and only afterwards split into tyre / hub by triangle radius. (The first
   version split before simplifying, which left open borders that the simplifier chewed up — ragged rims, holes —
   and used a clustering-style simplifier that shredded the thin gimbal plates.)
4. Solves the planar closed five-bar chain and the gas spring (spring1 revolute + spring2 prismatic) for the 15 leg
   lengths (190–370 mm), rotates the leg so the wheel hangs below the hip, and stores the joint angles.
5. Packs everything into one binary: `PWM1` | JSON (URDF joint tree, mesh table, poses) | int16-quantised vertex
   positions + uint16 indices.

Rebuild (needs `numpy scipy meshoptimizer` in a throw-away venv, not at run time):

    python3 -m venv venv && venv/bin/pip install numpy scipy meshoptimizer
    venv/bin/python tools/prepare-pinywheellegged-meshes.py <PinyWheellegged>/assets/urdf/wheelleg_v3 \
        assets/projects/pinywheellegged/robot-meshes.bin

## Motors and markers
Ten motors are separate meshes (own highlight group each) and carry a small marker snapped to a vertex of that mesh:

| Group | Count | How it was located | Model per firmware |
| --- | --- | --- | --- |
| Hip joint | 4 | the four 98 x 51 x 98 mm blocks of `base_link`, matching a DAMIAO DM8009 envelope (about 97 mm dia, 54 mm long); fore/aft on each side | DM8009 (verified in firmware) |
| Hub | 2 | the 76 mm-diameter assembly in the middle of each wheel mesh (faces with radius < 31 mm), the size of a DJI M3508 | M3508 (verified) |
| Gimbal yaw | 1 | the 65 x 62 x 131 mm body on the yaw axis of `gimbal_yaw_link` (motor with its column) | DM4310 (verified: `Gimbal/Actuators/Standard`) |
| Gimbal pitch | 1 | the 57 mm disc plus body behind the pitch axis of `gimbal_pitch_link` (DM4310 sized) | DM4310 (verified) |
| Friction wheel | 2 | the symmetric pair of cylinders (42 x 41 x 43 mm) at the barrel entrance of `gimbal_pitch_link` | M3508 per firmware (`ArmorBooster/Actuators/DualFric`); the CAD body is smaller than a real M3508, so the position is from CAD only |

The hip-motor and hub-motor markers/meshes are identified from CAD geometry (size and place), not from labels.
Hip and hub motors are also the ones named in the existing leg text (DM8009 / M3508, FDCAN / CAN).

## Real vs approximate
- Real (from CAD/URDF): every mesh shape, the joint tree and origins, the closed-chain and spring kinematics.
  The sawtooth-looking openings of the wheels and the hexagon perforations of the gimbal are real CAD features.
- Structure markers: 1 = leg structure (on the rear link), 2 = chassis (snapped to a flat plate of the `base_link` top
  deck), 3 = gimbal (on the top cover above the centre of the gimbal). The positions are chosen for readability; the
  highlight groups are what is real.
- Highlight groups: the mesh pack still stores the older part ids (2 = gas spring, 3 = controllers/body). `model3d.js`
  maps them at load time: the gas-spring meshes join the leg structure, and the body meshes become the chassis
  (`base_link`) or the gimbal (`gimbal_yaw_link`, `gimbal_pitch_link`). Selecting the gimbal also lights its yaw,
  pitch and friction-wheel motors.
- Motor groups: see the table above; the friction-wheel motor body is the least certain one.

Debug hook: opening the page with `?pwdebug` exposes `window.__pwgl` (focusOn / setView) for close-up screenshots.

## Reinforcement-learning (RL) control on the page
The overview sentence, `RlInferTask` in the task map and `IDLE_RL` in the chassis state machine describe the robot
firmware, read from its source code.
- `RlInferTask` runs at 50 Hz on the chassis board only.
- `IDLE_RL` is entered only from `IDLE` and normally returns to it; a fault goes to `STOP`, which the caption states
  instead of a drawn line, like the other exits to `STOP`.
- Roles on the page, as set by the author: the RL policy is the main controller for everyday balancing and driving, LQR + VMC
  the fallback. The fallback is not an automatic takeover, since an RL fault goes to `STOP`. Jumping, climbing, self-righting, spinning and TANK are not RL.
