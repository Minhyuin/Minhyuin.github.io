/* PinyWheellegged: robot definition for assets/model3d.js (fields are described there).
 * For every leg length the prep script solved the closed five-bar chain (and the gas spring) and stored the joint angles;
 * they are interpolated between the 15 solved poses. */
window.PWL_ROBOT = (function () {
  'use strict';
  var JOINT = /_(front[1-4]|rear[12]|spring[12])_joint$/;

  return {
    parts: [null, 'leg', 'chassis', 'gimbal', 'mot-hip', 'mot-hub', 'mot-yaw', 'mot-pitch', 'mot-fric'],
    numbers: { leg: 1, chassis: 2, gimbal: 3 },
    parent: { 'mot-yaw': 'gimbal', 'mot-pitch': 'gimbal', 'mot-fric': 'gimbal' },   // the gimbal motors light up with the gimbal
    /* the mesh pack still carries older ids (2 = gas spring, 3 = controllers/body): spring -> leg, body -> chassis or gimbal by link */
    packPart: function (m) { return m.part === 2 ? 1 : m.part === 3 ? (m.link === 'base_link' ? 2 : 3) : m.part; },

    joints: function (pack, t) {
      var poses = pack.poses, f = Math.max(0, Math.min(1, t)) * (poses.length - 1);
      var i = Math.min(poses.length - 2, Math.floor(f)), u = f - i, a = poses[i].q, b = poses[i + 1].q, q = {};
      pack.joints.forEach(function (j) {
        var m = JOINT.exec(j.name), k = m ? pack.poseFields.indexOf(m[1]) : -1;
        if (k >= 0) q[j.name] = a[k] + (b[k] - a[k]) * u;
      });
      return q;
    },
    frame: function (pack, T) {
      var lift = pack.wheelRadius - T.right_wheel_link[14];      // wheel centre height above the hip (URDF z, mm)
      return { lift: lift, targetY: (lift + 290) / 2 };          // keep ground-to-gimbal-top centred for every leg length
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
