# PinyWheellegged 3D model — sources and rebuild notes

`robot-meshes.bin` (≈1.2 MB, 140k triangles, 29 meshes) is the only geometry the page loads. It is a decimated
copy of the robot CAD, not the original files.

## Origin
- URDF + STL meshes: `wheelleg_v3` in the PinyWheellegged project repository
  (`main/assets/urdf/wheelleg_v3`, files `urdf/wheelleg_v3_loop_closed.urdf` and `meshes/*.STL`).
  They are a SolidWorks-to-URDF export (sw_urdf_exporter 1.6.0) of the chassis assembly
  `11.12-V3-新底盘框架轮腿.SLDASM`. The CAD itself carries no "No.2" label; it belongs to the repository
  whose firmware is `2026_zzWheellegged_No2_Infantry`.
- Original size: ≈80 MB of STL (base_link alone 1 M triangles).

## What the prep script does (`tools/prepare-pinywheellegged-meshes.py`)
1. Welds the STL vertices and splits `base_link`, `gimbal_yaw_link`, `gimbal_pitch_link` into groups by connected
   component: main frame, hip-axis motors (leg part), other chassis parts, flat plates, small hardware.
   Components smaller than 3–6 mm (bolts, nuts, wire ends) are dropped.
2. Quadric edge-collapse decimation (`fast_simplification`) per group: frame 24k, hip 7k, parts 14k, small 13k,
   plates 4k, gimbal yaw 10.7k, pitch 32k triangles; rear1 3.5k, rear2 6k, wheel tyre 1.2k + hub 5.3k per side;
   the small front links and springs are kept as they are.
3. Solves the planar closed five-bar chain and the gas spring (spring1 revolute + spring2 prismatic) for the 15 leg
   lengths (190–370 mm), rotates the leg so the wheel hangs below the hip, and stores the joint angles.
4. Packs everything into one binary: `PWM1` | JSON (URDF joint tree, mesh table, poses) | int16-quantised vertex
   positions + uint16 indices.

Rebuild (needs `numpy scipy fast_simplification` in a throw-away venv, not at run time):

    python3 -m venv venv && venv/bin/pip install numpy scipy fast_simplification
    venv/bin/python tools/prepare-pinywheellegged-meshes.py <PinyWheellegged>/main/assets/urdf/wheelleg_v3 \
        assets/projects/pinywheellegged/robot-meshes.bin

## Real vs approximate
- Real (from CAD/URDF): every mesh shape, the joint tree and origins, the closed-chain and spring kinematics.
- Approximate: the markers for "controllers" (3). The CAD has no electronics labels; they are snapped to flat plates
  (top deck of `base_link`, rear-top plate of `gimbal_yaw_link`), which may or may not be the real boards.
