/* Shrimp Infantry: robot definition for assets/model3d.js (fields are described there).
 * Idle motion: the chassis sways left and right on the spot with the wheels rolling along, while the gimbal keeps its
 * heading and slowly looks up and down. */
window.PWL_ROBOT = (function () {
  'use strict';
  var SWAY = .55, SWAY_W = .5;                 // rad, rad/s
  var PITCH_MIN = -.35, PITCH_MAX = .3;        // URDF limits
  var WHEEL_ARM = 215, WHEEL_R = 76.5;         // wheel centre to robot centre, wheel radius (mm)

  function sway(clock) { return SWAY * Math.sin(SWAY_W * clock); }

  return {
    parts: [null, 'chassis', 'gimbal', 'mot-wheel', 'mot-yaw', 'mot-loader', 'mot-pitch', 'mot-fric'],
    numbers: { chassis: 1, gimbal: 2 },
    parent: { 'mot-wheel': 'chassis', 'mot-yaw': 'chassis', 'mot-loader': 'chassis', 'mot-pitch': 'gimbal', 'mot-fric': 'gimbal' },
    xray: ['mot-wheel', 'mot-yaw', 'mot-loader', 'mot-pitch', 'mot-fric'],
    motion: true,
    base: sway,
    joints: function (pack, t, clock) {
      var a = sway(clock), roll = a * WHEEL_ARM / WHEEL_R, p = -.16 * Math.sin(.37 * clock);
      return {
        yaw: a,                          // the yaw axis points down, so this cancels the chassis turn
        pitch: Math.max(PITCH_MIN, Math.min(PITCH_MAX, p)),
        wheel1: roll, wheel2: roll, wheel3: roll, wheel4: roll
      };
    },
    frame: function (pack, T) { return { lift: pack.wheelRadius - T.wheel1[14], targetY: 180 }; },

    yaw: 2.3, pitch: .3,                         // front left, like the main photo
    /* the real robot is black all over; lifted so that plates, armour and motors stay readable */
    colours: {
      light: { armor: '#35332E', body: '#66625A', dark: '#4B4842', motor: '#9C988C', tyre: '#262420' },
      dark: { armor: '#36342F', body: '#6E6A60', dark: '#504D46', motor: '#A8A497', tyre: '#24231F' }
    },
    radius: 296, rings: [350, 500, 670], fade: [410, 820], shadow: [320, 320],

    /* Motors are not separate links in the URDF; each body was recognised by its size and place (see SOURCES.md).
       n = outward direction of the face the marker sits on (link frame, mm). */
    anchors: [
      { part: 'chassis', mesh: 'base_parts', at: [195, 0, 235] },
      { part: 'gimbal', mesh: 'pitch_plates', at: [-20, 84, 0] },
      { part: 'mot-wheel', mesh: 'wheel_motor', link: 'wheel1', at: [0, 0, 5], n: [0, 0, 1], motor: true },
      { part: 'mot-wheel', mesh: 'wheel_motor', link: 'wheel2', at: [0, 0, 5], n: [0, 0, 1], motor: true },
      { part: 'mot-wheel', mesh: 'wheel_motor', link: 'wheel3', at: [0, 0, 5], n: [0, 0, 1], motor: true },
      { part: 'mot-wheel', mesh: 'wheel_motor', link: 'wheel4', at: [0, 0, 5], n: [0, 0, 1], motor: true },
      { part: 'mot-yaw', mesh: 'yaw_motor', at: [113, 0, 140], n: [1, 0, 0], motor: true },
      { part: 'mot-loader', mesh: 'loader_motor', at: [0, 70, 140], n: [0, 0, 1], motor: true },
      { part: 'mot-pitch', mesh: 'pitch_motor', at: [-57, 38, 23], n: [0, 1, 0], motor: true },
      { part: 'mot-fric', mesh: 'fric_motors', at: [63, 0, 58.7], n: [0, 0, 1], motor: true },
      { part: 'mot-fric', mesh: 'fric_motors', at: [63, 0, -58.7], n: [0, 0, -1], motor: true }
    ]
  };
})();
