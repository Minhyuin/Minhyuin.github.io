/* PinyWheellegged — compact WebGL (v1) renderer for the simplified 3D robot model.
 *
 * No library, no network: ~25 KB of plain JS. Procedural geometry (boxes, cylinders, spheres) placed from the
 * wheelleg_v3 URDF numbers (see tools/extract-pinywheellegged-geometry.py and window.PWL_MODEL):
 *   - the leg link points come from the closed-chain solve (planar, x forward, v down, mm);
 *   - lateral offsets: front chain 199.5 mm, rear chain 183.5 mm (URDF joint origins), wheel radius 58.7 mm;
 *   - chassis / gimbal blocks are simplified from the base_link / gimbal_* mesh bounding boxes
 *     (base x -274…279 mm, gimbal x -206…215 mm, top at about 285 mm above the hip axis).
 * Board and IMU markers are schematic (the URDF has no electronics).
 *
 * Coordinates here: X forward, Y up, Z lateral (left = +Z), millimetres, hip axis at the origin.
 * Part ids: 1 = leg model, 2 = gas spring, 3 = controllers.
 */
(function () {
  'use strict';

  var PARTS = { leg: 1, spring: 2, mcu: 3 };
  var PART_NAMES = [null, 'leg', 'spring', 'mcu'];

  /* ───────── tiny math (column-major mat4) ───────── */
  function mul(a, b) {
    var o = new Float32Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  }
  function persp(fovy, aspect, n, f) {
    var t = 1 / Math.tan(fovy / 2), o = new Float32Array(16);
    o[0] = t / aspect; o[5] = t; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f);
    return o;
  }
  function norm(v) { var l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function lookAt(eye, tg, up) {
    var z = norm(sub(eye, tg)), x = norm(cross(up, z)), y = cross(z, x), o = new Float32Array(16);
    o[0] = x[0]; o[1] = y[0]; o[2] = z[0]; o[4] = x[1]; o[5] = y[1]; o[6] = z[1]; o[8] = x[2]; o[9] = y[2]; o[10] = z[2];
    o[12] = -dot(x, eye); o[13] = -dot(y, eye); o[14] = -dot(z, eye); o[15] = 1;
    return o;
  }
  function hex(h) {
    h = h.replace('#', '');
    return [parseInt(h.substr(0, 2), 16) / 255, parseInt(h.substr(2, 2), 16) / 255, parseInt(h.substr(4, 2), 16) / 255];
  }

  /* ───────── geometry ───────── */
  function boxGeo() {
    var pos = [], nrm = [], sm = [], idx = [];
    var faces = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    faces.forEach(function (n) {
      var u = n[0] ? [0, 1, 0] : (n[1] ? [0, 0, 1] : [1, 0, 0]);
      var v = cross(n, u), base = pos.length / 3;
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (s) {
        var p = [n[0] * .5 + u[0] * .5 * s[0] + v[0] * .5 * s[1], n[1] * .5 + u[1] * .5 * s[0] + v[1] * .5 * s[1], n[2] * .5 + u[2] * .5 * s[0] + v[2] * .5 * s[1]];
        pos.push(p[0], p[1], p[2]); nrm.push(n[0], n[1], n[2]);
        var q = norm(p); sm.push(q[0], q[1], q[2]);
      });
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    });
    return { pos: pos, nrm: nrm, sm: sm, idx: idx };
  }
  function cylGeo(N) {
    var pos = [], nrm = [], sm = [], idx = [], i, a, c, s, base;
    for (i = 0; i <= N; i++) {
      a = i / N * Math.PI * 2; c = Math.cos(a); s = Math.sin(a);
      pos.push(c, s, -.5, c, s, .5); nrm.push(c, s, 0, c, s, 0); sm.push(c, s, -.35, c, s, .35);
    }
    for (i = 0; i < N; i++) { base = i * 2; idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3); }
    [-1, 1].forEach(function (z) {
      var ctr = pos.length / 3;
      pos.push(0, 0, z * .5); nrm.push(0, 0, z); sm.push(0, 0, z);
      for (i = 0; i <= N; i++) {
        a = i / N * Math.PI * 2; c = Math.cos(a); s = Math.sin(a);
        pos.push(c, s, z * .5); nrm.push(0, 0, z); sm.push(c * .7, s * .7, z * .7);
      }
      for (i = 0; i < N; i++) { if (z > 0) idx.push(ctr, ctr + 1 + i, ctr + 2 + i); else idx.push(ctr, ctr + 2 + i, ctr + 1 + i); }
    });
    return { pos: pos, nrm: nrm, sm: sm, idx: idx };
  }
  function sphGeo(LA, LO) {
    var pos = [], nrm = [], idx = [], i, j;
    for (i = 0; i <= LA; i++) {
      var th = i / LA * Math.PI;
      for (j = 0; j <= LO; j++) {
        var ph = j / LO * Math.PI * 2, x = Math.sin(th) * Math.cos(ph), y = Math.cos(th), z = Math.sin(th) * Math.sin(ph);
        pos.push(x, y, z); nrm.push(x, y, z);
      }
    }
    for (i = 0; i < LA; i++) for (j = 0; j < LO; j++) {
      var a = i * (LO + 1) + j, b = a + LO + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    return { pos: pos, nrm: nrm, sm: nrm.slice(), idx: idx };
  }

  /* ───────── shaders ───────── */
  var VS = 'attribute vec3 aPos;attribute vec3 aNrm;attribute vec3 aSm;' +
    'uniform mat4 uVP;uniform mat4 uM;uniform mat3 uN;uniform float uOutline;uniform vec2 uPx;' +
    'varying vec3 vN;varying vec3 vW;' +
    'void main(){vec4 w=uM*vec4(aPos,1.);vW=w.xyz;vN=uN*aNrm;vec4 c=uVP*w;' +
    'if(uOutline>0.){vec4 cn=uVP*vec4(uN*aSm,0.);vec2 d=cn.xy;float l=length(d);if(l>1e-5)d/=l;c.xy+=d*uOutline*uPx*c.w;}' +
    'gl_Position=c;}';
  var FS = '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\nvarying vec3 vN;varying vec3 vW;' +
    'uniform vec3 uColor;uniform vec3 uSky;uniform vec3 uGnd;uniform vec3 uCam;uniform vec3 uAccent;uniform float uHl;' +
    'uniform vec4 uLine;uniform float uOutline;uniform float uGhost;' +
    'void main(){if(uOutline>0.){gl_FragColor=vec4(uLine.rgb*uLine.a*uGhost,uLine.a*uGhost);return;}' +
    'vec3 n=normalize(vN);if(!gl_FrontFacing)n=-n;' +
    'vec3 kd=normalize(vec3(.45,.8,.55));float key=max(dot(n,kd),0.);float fill=max(dot(n,normalize(vec3(-.6,.2,-.5))),0.)*.22;' +
    'vec3 amb=mix(uGnd,uSky,n.y*.5+.5);vec3 c=uColor*(amb*.58+vec3(key*.46+fill));' +
    'float rim=pow(1.-max(dot(n,normalize(uCam-vW)),0.),3.)*.18;c+=rim;' +
    'c=mix(c,uAccent*(.62+.5*key),uHl);gl_FragColor=vec4(c*uGhost,uGhost);}';
  var PFS = 'precision mediump float;uniform vec3 uId;void main(){gl_FragColor=vec4(uId,1.);}';
  var GVS = 'attribute vec3 aPos;uniform mat4 uVP;varying vec3 vW;void main(){vW=aPos;gl_Position=uVP*vec4(aPos,1.);}';
  var GFS = 'precision mediump float;varying vec3 vW;uniform vec4 uRing;uniform vec4 uShadow;uniform float uPxMm;' +
    'float ring(float d,float r,float w){return 1.-smoothstep(w*.5,w*.5+uPxMm*1.2,abs(d-r));}' +
    'void main(){float d=length(vW.xz);float fade=1.-smoothstep(520.,1050.,d);' +
    'float ang=atan(vW.z,vW.x)/6.2831853+.5;' +
    'float dash=step(.5,fract(ang*(d<500.?64.:d<700.?96.:128.)));' +
    'float r=max(ring(d,430.,2.2)*dash,max(ring(d,640.,2.2)*dash,ring(d,860.,2.2)*dash))*fade;' +
    'vec2 e=vec2(vW.x/360.,vW.z/290.);float sh=(1.-smoothstep(.25,1.,length(e)))*uShadow.a;' +
    'float ra=r*uRing.a;vec3 col=uRing.rgb*ra+uShadow.rgb*sh*(1.-ra);float a=ra+sh*(1.-ra);gl_FragColor=vec4(col,a);}';

  function shader(gl, type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function program(gl, vs, fs, attrs) {
    var p = gl.createProgram();
    gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, fs));
    attrs.forEach(function (a, i) { gl.bindAttribLocation(p, i, a); });
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < n; i++) { var info = gl.getActiveUniform(p, i); u[info.name] = gl.getUniformLocation(p, info.name); }
    return { p: p, u: u };
  }
  function vbo(gl, data, type) {
    var b = gl.createBuffer(), t = type || gl.ARRAY_BUFFER;
    gl.bindBuffer(t, b);
    gl.bufferData(t, type === gl.ELEMENT_ARRAY_BUFFER ? new Uint16Array(data) : new Float32Array(data), gl.STATIC_DRAW);
    return b;
  }
  function upload(gl, g) {
    return { pos: vbo(gl, g.pos), nrm: vbo(gl, g.nrm), sm: vbo(gl, g.sm), idx: vbo(gl, g.idx, gl.ELEMENT_ARRAY_BUFFER), n: g.idx.length };
  }

  /* ───────── palettes (light / dark) ───────── */
  var PAL = {
    light: {
      sky: '#FFFDF6', gnd: '#BDB6A3', link: '#EFE9D9', body: '#4B473F', dark: '#2B2A26', tyre: '#1F1E1B', hub: '#EDE8DA',
      motor: '#6F6B5F', spring: '#8FA571', board: '#EAE4D0', chip: '#1F1E1B', ghost: '#C4BEAD',
      line: '#1F1E1B', lineA: 0.92, ring: '#9B9890', ringA: .6, shadow: '#3A3832', shadowA: .22
    },
    dark: {
      sky: '#8B867A', gnd: '#2A2822', link: '#D2CCBA', body: '#6C675B', dark: '#2A2822', tyre: '#0F0F0D', hub: '#A39E8D',
      motor: '#7C786A', spring: '#8FA571', board: '#DAD4C0', chip: '#15140F', ghost: '#5B574C',
      line: '#0C0C0A', lineA: .95, ring: '#7C786A', ringA: .6, shadow: '#000000', shadowA: .5
    }
  };
  var ACCENT = hex('#E4825F');

  /* ───────── scene ───────── */
  function create(opts) {
    var wrap = opts.wrap, canvas = opts.canvas;
    var M = window.PWL_MODEL;
    var gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power' });
    if (!gl) throw new Error('no webgl');

    var prog = program(gl, VS, FS, ['aPos', 'aNrm', 'aSm']);
    var pick = program(gl, VS, PFS, ['aPos', 'aNrm', 'aSm']);
    var grnd = program(gl, GVS, GFS, ['aPos']);
    var GEO = { box: upload(gl, boxGeo()), cyl: upload(gl, cylGeo(28)), sph: upload(gl, sphGeo(10, 16)) };
    var groundBuf = vbo(gl, [-1400, 0, -1400, 1400, 0, -1400, 1400, 0, 1400, -1400, 0, 1400]);
    var groundIdx = vbo(gl, [0, 2, 1, 0, 3, 2], gl.ELEMENT_ARRAY_BUFFER);

    /* offscreen picking target */
    var fbo = gl.createFramebuffer(), ftex = gl.createTexture(), frb = gl.createRenderbuffer(), fw = 0, fh = 0;
    function sizeFbo(w, h) {
      if (w === fw && h === fh) return;
      fw = w; fh = h;
      gl.bindTexture(gl.TEXTURE_2D, ftex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.bindRenderbuffer(gl.RENDERBUFFER, frb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, ftex, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, frb);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    /* ── objects ── */
    var objs = [];
    function add(kind, part, hlw, col, ghost) {
      var o = { kind: kind, part: part || 0, hlw: hlw == null ? 1 : hlw, col: col, ghost: ghost ? 1 : 0, o: [0, 0, 0], ax: [1, 0, 0], ay: [0, 1, 0], az: [0, 0, 1], s: [1, 1, 1], dyn: false };
      objs.push(o); return o;
    }
    function place(o, c, ex, ey, ez, sx, sy, sz) { o.o = c; o.ax = ex; o.ay = ey; o.az = ez; o.s = [sx, sy, sz]; return o; }
    function axisBox(o, c, sx, sy, sz) { return place(o, c, [1, 0, 0], [0, 1, 0], [0, 0, 1], sx, sy, sz); }
    /* box from min / max corners */
    function boxMM(o, x0, x1, y0, y1, z0, z1) { return axisBox(o, [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], x1 - x0, y1 - y0, z1 - z0); }
    /* bar between two points in the XY plane (thickness along Z) */
    function bar(o, a, b, w, t, z) {
      var d = [b[0] - a[0], b[1] - a[1], 0], l = Math.hypot(d[0], d[1]) || 1e-3, ex = [d[0] / l, d[1] / l, 0];
      return place(o, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z], ex, [-ex[1], ex[0], 0], [0, 0, 1], l, w, t);
    }
    /* cylinder along an arbitrary axis between two points */
    function cylAB(o, a, b, r) {
      var d = sub(b, a), l = Math.hypot(d[0], d[1], d[2]) || 1e-3, az = [d[0] / l, d[1] / l, d[2] / l];
      var up = Math.abs(az[1]) > .9 ? [1, 0, 0] : [0, 1, 0], ex = norm(cross(up, az)), ey = cross(az, ex);
      return place(o, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], ex, ey, az, r, r, l);
    }
    function cylZ(o, x, y, z0, z1, r) { return cylAB(o, [x, y, z0], [x, y, z1], r); }

    var side = [1, -1];
    var W = M.wheelRadius;

    /* chassis (simplified frame from the base_link bounding box) */
    var bodyC = 'body', darkC = 'dark', linkC = 'link';
    boxMM(add('box', 3, .16, bodyC), -270, 275, -163, -143, -152, 152);          // bottom plate
    boxMM(add('box', 3, .16, bodyC), -255, 262, 44, 56, -152, 152);              // top deck
    side.forEach(function (s) {
      [[-252, -150], [150, 252]].forEach(function (r) {                          // pillars / side plates
        boxMM(add('box', 3, .16, bodyC), r[0], r[1], -143, 44, s > 0 ? 140 : -152, s > 0 ? 152 : -140);
      });
    });
    boxMM(add('box', 3, .12, darkC), -60, 130, -140, 44, -78, 78);               // battery block
    boxMM(add('box', 3, .12, bodyC), 260, 279, -120, 20, -110, 110);             // front plate
    boxMM(add('box', 3, .12, bodyC), -274, -262, -120, 20, -110, 110);           // rear plate

    /* gimbal (grey silhouette, belongs to the gimbal controller) */
    var gb = 'ghost';
    boxMM(add('box', 3, .14, gb, 1), -200, 40, 56, 100, -100, 100);
    side.forEach(function (s) { boxMM(add('box', 3, .14, gb, 1), -200, 30, 100, 282, s > 0 ? 88 : -100, s > 0 ? 100 : -88); });
    boxMM(add('box', 3, .14, gb, 1), -40, 160, 150, 262, -62, 62);               // shooter body
    cylAB(add('cyl', 3, .14, gb, 1), [40, 206, 0], [215, 206, 0], 22);           // barrel
    boxMM(add('box', 3, .14, gb, 1), -165, -115, 262, 292, -30, 30);             // camera / sensor stub

    /* controller boards + onboard IMU (schematic markers) */
    var bc = boxMM(add('box', 3, 1, 'board'), 70, 190, 56, 62, -48, 48);          // chassis board
    boxMM(add('box', 3, 1, 'chip'), 115, 145, 62, 68, -16, 16);                   // MCU
    boxMM(add('box', 3, 1, 'chip'), 152, 168, 62, 66, 20, 36);                    // IMU (BMI088)
    boxMM(add('box', 3, 1, 'board'), -170, -60, 100, 106, -44, 44);               // gimbal board
    boxMM(add('box', 3, 1, 'chip'), -135, -105, 106, 112, -16, 16);               // MCU
    boxMM(add('box', 3, 1, 'chip'), -98, -82, 106, 110, 20, 36);                  // IMU (BMI088)

    /* legs (dynamic, rebuilt by setPose) */
    var legs = [];
    side.forEach(function (s) {
      var L = { s: s };
      L.hipRear = cylZ(add('cyl', 1, 1, 'motor'), 0, 0, s * 156, s * 182, 40);
      L.hipFront = cylZ(add('cyl', 1, 1, 'motor'), 0, 0, s * 206, s * 232, 40);
      L.hipCapF = cylZ(add('cyl', 1, 1, 'dark'), 0, 0, s * 232, s * 236, 16);
      L.f = [0, 1, 2, 3].map(function () { return add('box', 1, 1, 'link'); });
      L.r1 = add('box', 1, 1, 'link'); L.r2 = add('box', 1, 1, 'link');
      L.j = [0, 1, 2, 3, 4, 5, 6].map(function () { return add('cyl', 1, 1, 'dark'); });
      L.tyre = add('cyl', 1, 1, 'tyre'); L.rim = add('cyl', 1, 1, 'hub'); L.hub = add('cyl', 1, 1, 'dark');
      L.spokes = [0, 1, 2, 3, 4].map(function () { return add('box', 1, 1, 'dark'); });
      L.sprBody = add('cyl', 2, 1, 'spring'); L.sprRod = add('cyl', 2, 1, 'dark');
      L.sprEnd1 = add('sph', 2, 1, 'spring'); L.sprEnd2 = add('sph', 2, 1, 'dark');
      L.all = objs.slice(objs.indexOf(L.hipRear));
      legs.push(L);
    });
    legs.forEach(function (L) { L.all = L.all.filter(function (o) { return o.part === 1 || o.part === 2; }); });

    var offsetY = 0, lastP = null;
    function setPose(P) {
      lastP = P;
      offsetY = P.wheel[1] + W;           // lift the whole robot so the tyre touches the ground (y = 0)
      var yo = 0;
      function q(n) { return [P[n][0], -P[n][1]]; }       // planar (x, v down) -> (X, Y up), hip at the origin
      var hip = q('hip');
      legs.forEach(function (L) {
        var s = L.s, zf = s * 199.5, zr = s * 183.5, zw = s * 188;
        function p3(n, z) { var a = q(n); return [a[0], a[1], z]; }
        place(L.hipRear, [0, yo, s * 169], [1, 0, 0], [0, 1, 0], [0, 0, 1], 80, 80, 26);
        place(L.hipFront, [0, yo, s * 219], [1, 0, 0], [0, 1, 0], [0, 0, 1], 80, 80, 26);
        place(L.hipCapF, [0, yo, s * 234], [1, 0, 0], [0, 1, 0], [0, 0, 1], 32, 32, 4);
        bar(L.f[0], q('hip'), q('f2'), 24, 9, zf);
        bar(L.f[1], q('f2'), q('f3'), 21, 9, zf);
        bar(L.f[2], q('f3'), q('f4'), 21, 9, zf);
        bar(L.f[3], q('f4'), q('a4f'), 21, 9, zf);
        bar(L.r1, q('hip'), q('r2'), 27, 10, zr);
        bar(L.r2, q('a4r'), q('wheel'), 24, 10, zw);
        var jn = [['f2', zf, zf], ['f3', zf, zf], ['f4', zf, zf], ['a3f', zr, zf], ['a4f', zw, zf], ['r2', zr, zw], ['wheel', zw, s * 226]];
        jn.forEach(function (j, i) { var a = q(j[0]); cylAB(L.j[i], [a[0], a[1], j[1] - s * 6], [a[0], a[1], j[2] + s * 7], 9); });
        var w = q('wheel'), wz0 = s * 193, wz1 = s * 237;
        cylAB(L.tyre, [w[0], w[1], wz0], [w[0], w[1], wz1], W);
        cylAB(L.rim, [w[0], w[1], wz0 - s * 1], [w[0], w[1], wz1 + s * 2], W - 12);
        cylAB(L.hub, [w[0], w[1], wz0], [w[0], w[1], wz1 + s * 6], 10);
        L.spokes.forEach(function (sp, k) {
          var a = k * Math.PI * 2 / 5 + .3, ex = [Math.cos(a), Math.sin(a), 0];
          place(sp, [w[0] + ex[0] * (W - 12) / 2, w[1] + ex[1] * (W - 12) / 2, s * 238], ex, [-ex[1], ex[0], 0], [0, 0, 1], W - 14, 6, 3);
        });
        /* gas spring: s1 on rear1, s2 on rear2 */
        var a = p3('s1', s * 170), b = p3('s2', s * 170), d = sub(b, a), l = Math.hypot(d[0], d[1]), u = [d[0] / l, d[1] / l, 0];
        var m = [a[0] + u[0] * l * .52, a[1] + u[1] * l * .52, a[2]];
        cylAB(L.sprBody, a, m, 12); cylAB(L.sprRod, m, b, 6);
        place(L.sprEnd1, a, [1, 0, 0], [0, 1, 0], [0, 0, 1], 11, 11, 11); place(L.sprEnd2, b, [1, 0, 0], [0, 1, 0], [0, 0, 1], 9, 9, 9);
      });
      invalidate();
    }

    /* ── state ── */
    var pal = PAL.light, selected = 0, hovered = 0, partHl = [0, 0, 0, 0];
    var yaw = .78, pitch = .36, auto = !!opts.autoRotate, speed = 0, lastInteract = -1e9, hoverIn = false, dragging = false;
    var width = 0, height = 0, dpr = 1, visible = true, running = false, lastT = 0, dirty = true, lost = false;
    var cam = [0, 0, 0], VP = null;
    var TARGET_Y = 270, FOV = 30 * Math.PI / 180;

    function theme() {
      var t = document.documentElement.getAttribute('data-theme');
      if (t !== 'dark' && t !== 'light') t = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      pal = PAL[t]; invalidate();
    }
    function colour(name) { return hex(pal[name]); }

    function resize() {
      var r = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      var w = Math.max(2, Math.round(r.width * dpr)), h = Math.max(2, Math.round(r.height * dpr));
      if (w !== width || h !== height) { width = canvas.width = w; height = canvas.height = h; sizeFbo(w, h); }
      invalidate();
    }

    function cameraMatrix() {
      var asp = width / height, R = 410;
      var dist = R / (Math.tan(FOV / 2) * Math.min(1, asp)) * 1.02;
      cam = [Math.cos(pitch) * Math.sin(yaw) * dist, TARGET_Y + Math.sin(pitch) * dist, Math.cos(pitch) * Math.cos(yaw) * dist];
      var V = lookAt(cam, [0, TARGET_Y, 0], [0, 1, 0]);
      VP = mul(persp(FOV, asp, 200, 6000), V);
    }

    function setAttribs(g) {
      gl.bindBuffer(gl.ARRAY_BUFFER, g.pos); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, g.nrm); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, g.sm); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.idx);
    }
    var Mm = new Float32Array(16), Nn = new Float32Array(9);
    function setModel(o, U) {
            Mm[0] = o.ax[0] * o.s[0]; Mm[1] = o.ax[1] * o.s[0]; Mm[2] = o.ax[2] * o.s[0]; Mm[3] = 0;
      Mm[4] = o.ay[0] * o.s[1]; Mm[5] = o.ay[1] * o.s[1]; Mm[6] = o.ay[2] * o.s[1]; Mm[7] = 0;
      Mm[8] = o.az[0] * o.s[2]; Mm[9] = o.az[1] * o.s[2]; Mm[10] = o.az[2] * o.s[2]; Mm[11] = 0;
      Mm[12] = o.o[0]; Mm[13] = o.o[1] + offsetY; Mm[14] = o.o[2]; Mm[15] = 1;
      Nn[0] = o.ax[0] / o.s[0]; Nn[1] = o.ax[1] / o.s[0]; Nn[2] = o.ax[2] / o.s[0];
      Nn[3] = o.ay[0] / o.s[1]; Nn[4] = o.ay[1] / o.s[1]; Nn[5] = o.ay[2] / o.s[1];
      Nn[6] = o.az[0] / o.s[2]; Nn[7] = o.az[1] / o.s[2]; Nn[8] = o.az[2] / o.s[2];
      gl.uniformMatrix4fv(U.uM, false, Mm); gl.uniformMatrix3fv(U.uN, false, Nn);
    }

    function drawObjs(P, mode) {
      var U = P.u, last = null;
      objs.forEach(function (o, i) {
        var g = GEO[o.kind];
        if (g !== last) { setAttribs(g); last = g; }
        setModel(o, U);
        if (mode === 'pick') {
          if (!o.part) return;
          gl.uniform3f(U.uId, o.part / 255, 0, 0);
          gl.drawElements(gl.TRIANGLES, g.n, gl.UNSIGNED_SHORT, 0);
          return;
        }
        var c = colour(o.col), hl = partHl[o.part] * o.hlw;
        gl.uniform3fv(U.uColor, c); gl.uniform1f(U.uHl, hl); gl.uniform1f(U.uGhost, 1);
        gl.uniform1f(U.uOutline, 0);
        gl.drawElements(gl.TRIANGLES, g.n, gl.UNSIGNED_SHORT, 0);
      });
    }
    function drawOutlines(P) {
      var U = P.u, last = null, lc = hex(pal.line);
      gl.cullFace(gl.FRONT); gl.enable(gl.CULL_FACE);
      gl.uniform4f(U.uLine, lc[0], lc[1], lc[2], pal.lineA);
      gl.uniform1f(U.uOutline, 1);
      gl.uniform2f(U.uPx, 2.0 * dpr / width * 2, 2.0 * dpr / height * 2);
      objs.forEach(function (o) {
        var g = GEO[o.kind];
        if (g !== last) { setAttribs(g); last = g; }
        setModel(o, U);
        var hl = partHl[o.part] * o.hlw;
        var ac = ACCENT;
        gl.uniform4f(U.uLine, lc[0] + (ac[0] - lc[0]) * hl, lc[1] + (ac[1] - lc[1]) * hl, lc[2] + (ac[2] - lc[2]) * hl, pal.lineA);
        gl.uniform1f(U.uGhost, o.ghost ? .55 : 1);
        gl.drawElements(gl.TRIANGLES, g.n, gl.UNSIGNED_SHORT, 0);
      });
      gl.uniform1f(U.uGhost, 1);
      gl.disable(gl.CULL_FACE);
    }


    function render(mode) {
      cameraMatrix();
      gl.viewport(0, 0, width, height);
      if (mode === 'pick') { gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.clearColor(0, 0, 0, 0); gl.disable(gl.BLEND); }
      else { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clearColor(0, 0, 0, 0); }
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (mode !== 'pick') {
        /* ground */
        gl.useProgram(grnd.p);
        gl.uniformMatrix4fv(grnd.u.uVP, false, VP);
        var rc = hex(pal.ring), sc = hex(pal.shadow);
        gl.uniform4f(grnd.u.uRing, rc[0], rc[1], rc[2], pal.ringA);
        gl.uniform4f(grnd.u.uShadow, sc[0], sc[1], sc[2], pal.shadowA);
        var dist = Math.hypot(cam[0], cam[1] - TARGET_Y, cam[2]);
        gl.uniform1f(grnd.u.uPxMm, 1 / (height / (2 * Math.tan(FOV / 2) * dist)));
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.bindBuffer(gl.ARRAY_BUFFER, groundBuf); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
        gl.disableVertexAttribArray(1); gl.disableVertexAttribArray(2);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, groundIdx);
        gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
        gl.depthMask(true);
      }
      var Pg = mode === 'pick' ? pick : prog;
      gl.useProgram(Pg.p);
      gl.uniformMatrix4fv(Pg.u.uVP, false, VP);
      gl.uniform1f(Pg.u.uOutline, 0);
      if (mode !== 'pick') {
        var sky = hex(pal.sky), gnd = hex(pal.gnd);
        gl.uniform3fv(Pg.u.uSky, sky); gl.uniform3fv(Pg.u.uGnd, gnd);
        gl.uniform3fv(Pg.u.uCam, cam); gl.uniform3fv(Pg.u.uAccent, ACCENT);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.disable(gl.CULL_FACE);
        drawObjs(Pg, 'draw');
        drawOutlines(Pg);
      } else {
        drawObjs(Pg, 'pick');
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.enable(gl.BLEND);
      }
    }

    function pickAt(cx, cy) {
      if (!width) return 0;
      render('pick');
      var px = new Uint8Array(4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      var x = Math.max(0, Math.min(width - 1, Math.floor(cx * dpr))), y = Math.max(0, Math.min(height - 1, Math.floor(height - 1 - cy * dpr)));
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return px[0] < PART_NAMES.length ? px[0] : 0;
    }

    /* ── animation loop ── */
    function invalidate() { dirty = true; kick(); }
    function wantsLoop() {
      return visible && !lost && (auto || dirty || Math.abs(speed) > 1e-4 || partsAnimating());
    }
    function partsAnimating() {
      for (var i = 1; i < 4; i++) if (Math.abs(partHl[i] - target(i)) > .01) return true;
      return false;
    }
    function target(i) { return (i === selected ? 1 : 0) * .78 + (i === hovered && i !== selected ? .38 : 0) + (i === hovered && i === selected ? .1 : 0); }
    function kick() { if (!running && wantsLoop()) { running = true; lastT = 0; requestAnimationFrame(frame); } }
    function frame(t) {
      var dt = lastT ? Math.min(.05, (t - lastT) / 1000) : .016; lastT = t;
      var idle = (performance.now() - lastInteract) > 2400 && !hoverIn && !dragging;
      var goal = (auto && idle) ? opts.speed || .11 : 0;
      speed += (goal - speed) * Math.min(1, dt * 2.2);
      if (Math.abs(speed) < 1e-4 && !goal) speed = 0;
      yaw += speed * dt;
      var instant = opts.reduced && opts.reduced.matches;
      for (var i = 1; i < 4; i++) {
        var tg = target(i);
        partHl[i] = instant ? tg : partHl[i] + (tg - partHl[i]) * Math.min(1, dt * 12);
        if (Math.abs(partHl[i] - tg) < .01) partHl[i] = tg;
      }
      dirty = false;
      render('draw');
      canvas.setAttribute('data-yaw', yaw.toFixed(3));
      canvas.setAttribute('data-rotating', speed > 0.005 ? 'true' : 'false');
      if (opts.onFrame) opts.onFrame();
      if (wantsLoop()) requestAnimationFrame(frame); else running = false;
    }

    /* ── interaction ── */
    var downX = 0, downY = 0, lastX = 0, lastY = 0, downT = 0, moved = 0, pid = null;
    function localXY(e) { var r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
    function touch() { lastInteract = performance.now(); }
    canvas.addEventListener('pointerenter', function () { hoverIn = true; touch(); });
    canvas.addEventListener('pointerleave', function () { hoverIn = false; touch(); setHover(0); });
    canvas.addEventListener('pointerdown', function (e) {
      dragging = true; pid = e.pointerId; moved = 0; touch();
      var p = localXY(e); downX = p[0]; downY = p[1]; lastX = p[0]; lastY = p[1]; downT = performance.now();
      try { canvas.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
      kick();
    });
    var hoverRaf = 0, hoverPt = null;
    canvas.addEventListener('pointermove', function (e) {
      touch();
      var p = localXY(e);
      if (dragging && e.pointerId === pid) {
        var dx = p[0] - downX, dy = p[1] - downY;
        moved = Math.max(moved, Math.hypot(dx, dy));
        if (moved > 4) {
          yaw -= (p[0] - lastX) * .0085;
          pitch = Math.max(.04, Math.min(.85, pitch + (p[1] - lastY) * .006));
          invalidate();
        }
        lastX = p[0]; lastY = p[1];
        return;
      }
      if (e.pointerType === 'touch') return;
      hoverPt = p;
      if (!hoverRaf) hoverRaf = requestAnimationFrame(function () {
        hoverRaf = 0; if (!hoverPt) return;
        setHover(pickAt(hoverPt[0], hoverPt[1]));
      });
    });
    function endDrag(e, cancelled) {
      if (!dragging || e.pointerId !== pid) return;
      dragging = false; touch();
      try { canvas.releasePointerCapture(pid); } catch (x) { /* ignore */ }
      if (!cancelled && moved <= 6 && performance.now() - downT < 700) {
        var p = localXY(e), id = pickAt(p[0], p[1]);
        if (opts.onSelect) opts.onSelect(id ? PART_NAMES[id] : null);
      }
      kick();
    }
    canvas.addEventListener('pointerup', function (e) { endDrag(e, false); });
    canvas.addEventListener('pointercancel', function (e) { endDrag(e, true); });
    canvas.addEventListener('keydown', function (e) {
      var k = e.key, step = .12;
      if (k === 'ArrowLeft') yaw += step; else if (k === 'ArrowRight') yaw -= step;
      else if (k === 'ArrowUp') pitch = Math.min(.85, pitch + .06); else if (k === 'ArrowDown') pitch = Math.max(.04, pitch - .06);
      else return;
      e.preventDefault(); touch(); invalidate();
    });
    function setHover(id) {
      if (id === hovered) return;
      hovered = id; canvas.style.cursor = id ? 'pointer' : (dragging ? 'grabbing' : 'grab');
      if (opts.onHover) opts.onHover(id ? PART_NAMES[id] : null);
      kick();
    }
    canvas.style.cursor = 'grab';

    canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); lost = true; if (opts.onLost) opts.onLost(); });
    canvas.addEventListener('webglcontextrestored', function () { lost = false; if (opts.onRestored) opts.onRestored(); });

    if ('ResizeObserver' in window) new ResizeObserver(resize).observe(canvas); else window.addEventListener('resize', resize);
    if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { visible = es[0].isIntersecting; if (visible) invalidate(); }, { threshold: 0 }).observe(canvas);
    document.addEventListener('visibilitychange', function () { visible = !document.hidden; if (visible) invalidate(); });
    new MutationObserver(theme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', theme);

    /* world-space anchors for the numbered markers */
    function anchors() {
      if (!lastP) return [];
      function q(n) { return [lastP[n][0], -lastP[n][1] + offsetY]; }
      var h = q('hip'), r2 = q('r2'), o = offsetY;
      return [
        { part: 'leg', p: [(h[0] + r2[0]) / 2 - 10, (h[1] + r2[1]) / 2 - 10, 245] },
        { part: 'spring', p: [(q('s1')[0] + q('s2')[0]) / 2, (q('s1')[1] + q('s2')[1]) / 2 + 22, 170] },
        { part: 'mcu', p: [130, 74 + o, 0] },
        { part: 'mcu', p: [-115, 120 + o, 0] }
      ];
    }
    function project(p) {
      if (!VP) cameraMatrix();
      var x = VP[0] * p[0] + VP[4] * p[1] + VP[8] * p[2] + VP[12], y = VP[1] * p[0] + VP[5] * p[1] + VP[9] * p[2] + VP[13],
        w = VP[3] * p[0] + VP[7] * p[1] + VP[11] * p[2] + VP[15];
      var r = canvas.getBoundingClientRect();
      return { x: (x / w * .5 + .5) * r.width, y: (1 - (y / w * .5 + .5)) * r.height };
    }

    theme();
    resize();
    return {
      setPose: setPose,
      setSelected: function (name) { selected = PARTS[name] || 0; invalidate(); },
      setHover: function (name) { var id = PARTS[name] || 0; if (id !== hovered) { hovered = id; invalidate(); } },
      setAuto: function (v) { auto = !!v; speed = v ? speed : 0; if (v) touch(); invalidate(); },
      isAuto: function () { return auto; },
      yaw: function () { return yaw; },
      speed: function () { return speed; },
      interacting: function () { return hoverIn || dragging || (performance.now() - lastInteract) <= 2400; },
      anchors: anchors, project: project, redraw: invalidate, theme: theme,
      poke: touch, pickAt: pickAt,
      setView: function (y, p) { yaw = y; if (p != null) pitch = p; invalidate(); }
    };
  }

  window.PWL_3D = { create: create };
})();
