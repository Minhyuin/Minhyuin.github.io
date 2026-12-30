/* PinyWheellegged: robot definition for assets/model3d.js (fields are described there).
 * For every leg length the prep script solved the closed five-bar chain (and the gas spring) and stored the joint angles;
 * they are interpolated between the 15 solved poses.
 * Idle motion: the robot turns left and right on the spot with the two wheels rolling in opposite directions, the gimbal
 * keeps its heading and slowly looks up and down, and the legs slowly stretch a little and come back. */
window.PWL_ROBOT = (function () {
  'use strict';
  var JOINT = /_(front[1-4]|rear[12]|spring[12])_joint$/;
  var SWAY = .55, SWAY_W = .5;                 // rad, rad/s
  var PITCH = .13, PITCH_W = .37;              // rad, rad/s; positive = down
  var PITCH_MIN = -.5, PITCH_MAX = .26;        // URDF limits
  var STRETCH = .24, STRETCH_W = .42;          // share of the slider range (about 43 mm of leg length), rad/s
  var HALF_TRACK = 228.05;                     // wheel centre plane to robot centre (mm)
  var VIEW_Y = 277.5, STILL = 310;             // view centre; the view stands still up to this hip height (mm)

  function sway(clock) { return SWAY * Math.sin(SWAY_W * clock); }

  return {
    parts: [null, 'leg', 'chassis', 'gimbal', 'mot-hip', 'mot-hub', 'mot-yaw', 'mot-pitch', 'mot-fric'],
    numbers: { leg: 1, chassis: 2, gimbal: 3 },
    parent: { 'mot-yaw': 'gimbal', 'mot-pitch': 'gimbal', 'mot-fric': 'gimbal' },   // the gimbal motors light up with the gimbal
    /* the mesh pack still carries older ids (2 = gas spring, 3 = controllers/body): spring -> leg, body -> chassis or gimbal by link */
    packPart: function (m) { return m.part === 2 ? 1 : m.part === 3 ? (m.link === 'base_link' ? 2 : 3) : m.part; },

    motion: true,
    base: sway,
    /* starts and ends at the set leg length; near the long end it goes the other way */
    slide: function (t, clock) { return t + (t + STRETCH > 1 ? -1 : 1) * STRETCH * (1 - Math.cos(STRETCH_W * clock)) / 2; },
    joints: function (pack, t, clock) {
      var poses = pack.poses, f = Math.max(0, Math.min(1, t)) * (poses.length - 1);
      var i = Math.min(poses.length - 2, Math.floor(f)), u = f - i, a = poses[i].q, b = poses[i + 1].q, q = {};
      pack.joints.forEach(function (j) {
        var m = JOINT.exec(j.name), k = m ? pack.poseFields.indexOf(m[1]) : -1;
        if (k >= 0) q[j.name] = a[k] + (b[k] - a[k]) * u;
      });
      var a = sway(clock), roll = a * HALF_TRACK / pack.wheelRadius;
      q.gimbal_yaw_joint = -a;
      q.gimbal_pitch_joint = Math.max(PITCH_MIN, Math.min(PITCH_MAX, PITCH * Math.sin(PITCH_W * clock)));
      /* the wheel hangs on the rear leg, so the turn of that leg is taken out: only rolling is left. The wheel centre stays
         below the hip for every leg length, so stretching does not roll the wheels. */
      q.left_wheel_joint = -roll - q.left_rear1_joint - q.left_rear2_joint;
      q.right_wheel_joint = roll - q.right_rear1_joint - q.right_rear2_joint;
      return q;
    },
    frame: function (pack, T) {
      var lift = pack.wheelRadius - T.right_wheel_link[14];      // wheel centre height above the hip (URDF z, mm)
      return { lift: lift, targetY: VIEW_Y + Math.max(0, lift - STILL) / 2 };   // the ground stands still during idle motion; longer legs move the view up
    },

    /* Motors: n = outward direction of the face the marker sits on (link frame, mm, URDF axes). Hip: the four 98 x 51 x 98 mm
       DM8009-sized blocks of base_link; hub: outboard centre of each wheel (M3508 body); yaw / pitch: DM4310-sized bodies of the
       gimbal links; friction wheels: the symmetric pair beside the barrel entrance. */
    anchors: [
      { part: 'leg', mesh: 'right_rear1', at: 'centroid' },
      { part: 'chassis', mesh: 'base_plates', at: [107, 0, 60] },
      { part: 'gimbal', mesh: 'pitch_body', at: [-10, 0, 98] },     // top cover above the centre of the pitch assembly
      { part: 'mot-hip', mesh: 'base_hipmotor', at: [89, -155, -35], n: [0, -1, 0], motor: true },
      { part: 'mot-hip', mesh: 'base_hipmotor', at: [-90, -155, -35], n: [0, -1, 0], motor: true },
      { part: 'mot-hip', mesh: 'base_hipmotor', at: [89, 155, -35], n: [0, 1, 0], motor: true },
      { part: 'mot-hip', mesh: 'base_hipmotor', at: [-90, 155, -35], n: [0, 1, 0], motor: true },
      { part: 'mot-hub', mesh: 'right_hubmotor', at: 'hub', motor: true },
      { part: 'mot-hub', mesh: 'left_hubmotor', at: 'hub', motor: true },
      { part: 'mot-yaw', mesh: 'yaw_motor', at: [32, 0, 95], n: [1, 0, 0], motor: true },
      { part: 'mot-pitch', mesh: 'pitch_motor', at: [-80, -23, 0], n: [0, -1, 0], motor: true },
      { part: 'mot-fric', mesh: 'fric_motor', at: [76, -57, 4], n: [0, -1, 0], motor: true },
      { part: 'mot-fric', mesh: 'fric_motor', at: [76, 57, 4], n: [0, 1, 0], motor: true }
    ]
  };
})();
