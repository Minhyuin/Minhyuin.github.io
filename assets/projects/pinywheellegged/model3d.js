/* PinyWheellegged — compact WebGL (v1) renderer for the 3D robot model built from real CAD meshes.
 *
 * No library, no CDN: plain JS (~35 KB). The geometry is the wheelleg_v3 CAD export of the robot
 * (SolidWorks-to-URDF), decimated offline by tools/prepare-pinywheellegged-meshes.py into one compact binary,
 * assets/projects/pinywheellegged/robot-meshes.bin (≈3.1 MB, ~350k triangles, int16 positions + uint16 indices).
 * It is fetched only when the canvas comes within half a screen of the viewport; until it has arrived the canvas shows only the ground disc and a loading indicator.
 *
 * Kinematics: the URDF joint tree (origins, rpy, axes) is stored inside the binary; for every leg length the
 * prep script solved the closed five-bar chain (and the gas spring) and stored the joint angles. At run time the
 * angles are interpolated between the 15 solved poses and a full 3D forward-kinematics pass poses every link mesh.
 *
 * Coordinates here: X forward, Y up, Z = -(URDF y) (so the robot's RIGHT side is +Z), millimetres, hip axis at
 * the origin before the ground lift. Part ids: 1 = leg structure (incl. the gas spring), 2 = chassis body, 3 = gimbal assembly,
 * 4-8 = motor groups (hip, hub, gimbal yaw, gimbal pitch, friction wheels). The mesh pack still carries the older ids
 * (2 = gas spring, 3 = controllers/body); loadPack() maps them: spring -> leg, body meshes -> chassis or gimbal by link.
 */
(function () {
  'use strict';

  var PARTS = { leg: 1, chassis: 2, gimbal: 3, 'mot-hip': 4, 'mot-hub': 5, 'mot-yaw': 6, 'mot-pitch': 7, 'mot-fric': 8 };
  var PART_NAMES = [null, 'leg', 'chassis', 'gimbal', 'mot-hip', 'mot-hub', 'mot-yaw', 'mot-pitch', 'mot-fric'];
  var PARENT = [0, 0, 0, 0, 0, 0, 3, 3, 3];   /* the gimbal motors light up with the gimbal assembly */
  function packPart(m) { return m.part === 2 ? 1 : m.part === 3 ? (m.link === 'base_link' ? 2 : 3) : m.part; }
  var NP = PART_NAMES.length;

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

  /* 4x4 column-major in doubles, for the kinematics */
  function m4() { return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }
  function m4mul(a, b) {
    var o = new Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  }
  function m4trans(x, y, z) { var o = m4(); o[12] = x; o[13] = y; o[14] = z; return o; }
  /* URDF rpy: R = Rz(yaw) Ry(pitch) Rx(roll) */
  function m4rpy(r, p, y) {
    var cr = Math.cos(r), sr = Math.sin(r), cp = Math.cos(p), sp = Math.sin(p), cy = Math.cos(y), sy = Math.sin(y);
    return [cy * cp, sy * cp, -sp, 0,
      cy * sp * sr - sy * cr, sy * sp * sr + cy * cr, cp * sr, 0,
      cy * sp * cr + sy * sr, sy * sp * cr - cy * sr, cp * cr, 0,
      0, 0, 0, 1];
  }
  function m4axis(ax, q) {
    var l = Math.hypot(ax[0], ax[1], ax[2]) || 1, x = ax[0] / l, y = ax[1] / l, z = ax[2] / l, c = Math.cos(q), s = Math.sin(q), t = 1 - c;
    return [t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0,
      t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0,
      t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0,
      0, 0, 0, 1];
  }
  /* URDF (x fwd, y left, z up) -> scene (X fwd, Y up, Z = -y): a proper rotation, so no mirroring */
  var S2 = [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1];

  /* ───────── mesh pack ───────── */
  function parsePack(buf) {
    var dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x314d5750) throw new Error('bad mesh pack');   // 'PWM1'
    var jl = dv.getUint32(4, true), s = '', u8 = new Uint8Array(buf, 8, jl);
    for (var i = 0; i < jl; i++) s += String.fromCharCode(u8[i]);
    var doc = JSON.parse(s), base = 8 + jl;
    doc.meshes.forEach(function (m) {
      var q = new Int16Array(buf, base + m.ov, m.nv * 3), idx = new Uint16Array(buf, base + m.oi, m.nt * 3);
      var P = new Float32Array(m.nv * 3), k;
      for (k = 0; k < 3; k++) {
        var sc = (m.hi[k] - m.lo[k]) / 65535;
        for (i = 0; i < m.nv; i++) P[i * 3 + k] = m.lo[k] + (q[i * 3 + k] + 32768) * sc;
      }
      m.P = P; m.idx = idx;
    });
    return doc;
  }
  /* expand to non-indexed triangles with crease-aware normals (flat on hard edges, smooth on curved surfaces)
     + area-weighted vertex normals for the outline pass */
  function buildMesh(m) {
    var P = m.P, I = m.idx, nt = m.nt, nv = m.nv, f, c, i, g;
    var fn = new Float32Array(nt * 3), fu = new Float32Array(nt * 3);
    for (f = 0; f < nt; f++) {
      var a = I[f * 3] * 3, b = I[f * 3 + 1] * 3, d = I[f * 3 + 2] * 3;
      var ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[d] - P[a], vy = P[d + 1] - P[a + 1], vz = P[d + 2] - P[a + 2];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
      fn[f * 3] = nx; fn[f * 3 + 1] = ny; fn[f * 3 + 2] = nz;
      fu[f * 3] = nx / l; fu[f * 3 + 1] = ny / l; fu[f * 3 + 2] = nz / l;
    }
    var start = new Uint32Array(nv + 1);
    for (i = 0; i < nt * 3; i++) start[I[i] + 1]++;
    for (i = 0; i < nv; i++) start[i + 1] += start[i];
    var fill = start.slice(0, nv), list = new Uint32Array(nt * 3);
    for (f = 0; f < nt; f++) for (c = 0; c < 3; c++) list[fill[I[f * 3 + c]]++] = f;
    var pos = new Float32Array(nt * 9), nrm = new Float32Array(nt * 9), smo = new Float32Array(nt * 9);
    var vs = new Float32Array(nv * 3);
    for (i = 0; i < nv; i++) {
      var sx = 0, sy = 0, sz = 0;
      for (g = start[i]; g < start[i + 1]; g++) { var ff = list[g]; sx += fu[ff * 3] * 0 + fn[ff * 3]; sy += fn[ff * 3 + 1]; sz += fn[ff * 3 + 2]; }
      var ls = Math.hypot(sx, sy, sz) || 1;
      vs[i * 3] = sx / ls; vs[i * 3 + 1] = sy / ls; vs[i * 3 + 2] = sz / ls;
    }
    var COS = Math.cos(42 * Math.PI / 180);
    for (f = 0; f < nt; f++) {
      for (c = 0; c < 3; c++) {
        var v = I[f * 3 + c], o = f * 9 + c * 3, ax = 0, ay = 0, az = 0;
        for (g = start[v]; g < start[v + 1]; g++) {
          var h = list[g];
          if (fu[h * 3] * fu[f * 3] + fu[h * 3 + 1] * fu[f * 3 + 1] + fu[h * 3 + 2] * fu[f * 3 + 2] > COS) { ax += fn[h * 3]; ay += fn[h * 3 + 1]; az += fn[h * 3 + 2]; }
        }
        var la = Math.hypot(ax, ay, az);
        if (la < 1e-9) { ax = fu[f * 3]; ay = fu[f * 3 + 1]; az = fu[f * 3 + 2]; la = 1; }
        pos[o] = P[v * 3]; pos[o + 1] = P[v * 3 + 1]; pos[o + 2] = P[v * 3 + 2];
        nrm[o] = ax / la; nrm[o + 1] = ay / la; nrm[o + 2] = az / la;
        smo[o] = vs[v * 3]; smo[o + 1] = vs[v * 3 + 1]; smo[o + 2] = vs[v * 3 + 2];
      }
    }
    return { pos: pos, nrm: nrm, sm: smo, n: nt * 3 };
  }

  /* ───────── shaders ───────── */
  var VS = 'attribute vec3 aPos;attribute vec3 aNrm;attribute vec3 aSm;' +
    'uniform mat4 uVP;uniform mat4 uM;uniform mat3 uN;uniform float uOutline;uniform vec2 uPx;' +
    'varying vec3 vN;varying vec3 vW;' +
    'void main(){vec4 w=uM*vec4(aPos,1.);vW=w.xyz;vN=uN*aNrm;vec4 c=uVP*w;' +
    'if(uOutline>0.){vec4 cn=uVP*vec4(uN*aSm,0.);vec2 d=cn.xy;float l=length(d);if(l>1e-5)d/=l;c.xy+=d*uOutline*uPx*c.w;}' +
    'gl_Position=c;}';
  var FS = '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\nvarying vec3 vN;varying vec3 vW;' +
    'uniform vec3 uColor;uniform vec3 uSky;uniform vec3 uGnd;uniform vec3 uCam;uniform vec3 uAccent;uniform float uHl;uniform float uSpec;' +
    'uniform vec4 uLine;uniform float uOutline;' +
    'void main(){if(uOutline>0.){gl_FragColor=vec4(uLine.rgb*uLine.a,uLine.a);return;}' +
    'vec3 n=normalize(vN);if(!gl_FrontFacing)n=-n;' +
    'vec3 kd=normalize(vec3(.45,.8,.55));vec3 v=normalize(uCam-vW);' +
    'float key=max(dot(n,kd),0.);float fill=max(dot(n,normalize(vec3(-.6,.2,-.5))),0.)*.3;' +
    'vec3 amb=mix(uGnd,uSky,n.y*.5+.5);' +
    'vec3 lit=amb*.62+vec3(key*.62+fill);' +
    'vec3 c=uColor*lit;' +
    'float sp=pow(max(dot(n,normalize(kd+v)),0.),28.)*uSpec*key;c+=vec3(sp*.55);' +
    'float rim=pow(1.-max(dot(n,v),0.),3.)*.16;c+=rim*(.4+uSpec);' +
    'float lm=dot(c,vec3(.333));c=mix(c,uAccent*(.34+1.7*lm),uHl*.9);gl_FragColor=vec4(c,1.);}';
  var PFS = 'precision mediump float;uniform vec3 uId;void main(){gl_FragColor=vec4(uId,1.);}';
  var GVS = 'attribute vec3 aPos;uniform mat4 uVP;varying vec3 vW;void main(){vW=aPos;gl_Position=uVP*vec4(aPos,1.);}';
  var GFS = 'precision mediump float;varying vec3 vW;uniform vec4 uRing;uniform vec4 uShadow;uniform float uPxMm;' +
    'float ring(float d,float r,float w){return 1.-smoothstep(w*.5,w*.5+uPxMm*1.2,abs(d-r));}' +
    'void main(){float d=length(vW.xz);float fade=1.-smoothstep(520.,1050.,d);' +
    'float ang=atan(vW.z,vW.x)/6.2831853+.5;' +
    'float dash=step(.5,fract(ang*(d<500.?64.:d<700.?96.:128.)));' +
    'float r=max(ring(d,430.,2.2)*dash,max(ring(d,640.,2.2)*dash,ring(d,860.,2.2)*dash))*fade;' +
    'vec2 e=vec2(vW.x/380.,vW.z/300.);float sh=(1.-smoothstep(.2,1.,length(e)))*uShadow.a;' +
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
    gl.bufferData(t, type === gl.ELEMENT_ARRAY_BUFFER ? new Uint16Array(data) : (data instanceof Float32Array ? data : new Float32Array(data)), gl.STATIC_DRAW);
    return b;
  }

  /* ───────── palettes (light / dark) ───────── */
  var PAL = {
    light: {
      sky: '#FFFDF6', gnd: '#BDB6A3',
      body: '#34322D', dark: '#25241F', motor: '#5E5C56', metal: '#A9A599', board: '#BDB48F', link: '#C7C3B7',
      tyre: '#191815', hub: '#9D998D', spring: '#7F9A62', rod: '#CFCBBF',
      line: '#14130F', lineA: 0.9, ring: '#9B9890', ringA: .6, shadow: '#3A3832', shadowA: .24
    },
    dark: {
      sky: '#9A9588', gnd: '#2A2822',
      body: '#524F48', dark: '#3A3832', motor: '#807C70', metal: '#ADA999', board: '#B9AE86', link: '#C6C1B2',
      tyre: '#24231F', hub: '#9A9689', spring: '#8FA571', rod: '#D5D1C4',
      line: '#080807', lineA: .95, ring: '#7C786A', ringA: .6, shadow: '#000000', shadowA: .55
    }
  };
  var SPEC = { body: .22, dark: .16, motor: .4, metal: .6, board: .18, link: .42, tyre: .04, hub: .55, spring: .3, rod: .65 };
  var ACCENT = hex('#E4825F');

  /* ───────── scene ───────── */
  function create(opts) {
    var canvas = opts.canvas;
    var gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power' });
    if (!gl) throw new Error('no webgl');

    var prog = program(gl, VS, FS, ['aPos', 'aNrm', 'aSm']);
    var pick = program(gl, VS, PFS, ['aPos', 'aNrm', 'aSm']);
    var grnd = program(gl, GVS, GFS, ['aPos']);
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

    /* ── robot (filled in once the mesh pack has arrived) ── */
    var pack = null, objs = [], joints = [], byId = {}, qNow = null, tNow = 0.5, offsetY = 0, anchorsW = [];
    var ready = false, failed = false;

    function loadPack(buf) {
      pack = parsePack(buf);
      pack.meshes.forEach(function (m) {
        var g = buildMesh(m);
        var o = { id: m.id, link: m.link, part: packPart(m), mat: m.mat, n: g.n, m: new Float32Array(16), nm: new Float32Array(9),
          pos: vbo(gl, g.pos), nrm: vbo(gl, g.nrm), sm: vbo(gl, g.sm), src: m };
        objs.push(o); byId[m.id] = o;
        m.idx = null;                                         // free the index data, keep P for anchor snapping
      });
      joints = pack.joints;
      ready = true;
      setPoseT(tNow);
    }

    function qAt(t) {
      var poses = pack.poses, f = Math.max(0, Math.min(1, t)) * (poses.length - 1);
      var i = Math.min(poses.length - 2, Math.floor(f)), u = f - i, a = poses[i].q, b = poses[i + 1].q;
      return a.map(function (v, k) { return v + (b[k] - v) * u; });
    }
    var JQ = { front1: 0, front2: 1, front3: 2, front4: 3, rear1: 4, rear2: 5, spring1: 6, spring2: 7 };

    function fkAll(q) {
      var T = { base_link: m4() };
      joints.forEach(function (j) {
        var par = T[j.parent];
        var o = m4mul(m4trans(j.xyz[0] * 1000, j.xyz[1] * 1000, j.xyz[2] * 1000), m4rpy(j.rpy[0], j.rpy[1], j.rpy[2]));
        var mm = /_(front[1-4]|rear[12]|spring[12])_joint$/.exec(j.name), v = 0;
        if (mm && q) v = q[JQ[mm[1]]];
        var mo = m4();
        if (j.type === 'prismatic') mo = m4trans(j.axis[0] * v * 1000, j.axis[1] * v * 1000, j.axis[2] * v * 1000);
        else if (v) mo = m4axis(j.axis, v);
        T[j.child] = m4mul(m4mul(par, o), mo);
      });
      return T;
    }
    function nearest(o, T, local) {                              /* vertex of mesh o closest to a point given in its link frame */
      var P = o.src.P, best = 1e30, bi = 0, i;
      for (i = 0; i < P.length; i += 3) {
        var dx = P[i] - local[0], dy = P[i + 1] - local[1], dz = P[i + 2] - local[2], d = dx * dx + dy * dy + dz * dz;
        if (d < best) { best = d; bi = i; }
      }
      return worldPt(T, [P[bi], P[bi + 1], P[bi + 2]]);
    }
    function worldPt(T, p) {                                     /* link-frame mm -> scene (with the ground lift) */
      var x = T[0] * p[0] + T[4] * p[1] + T[8] * p[2] + T[12], y = T[1] * p[0] + T[5] * p[1] + T[9] * p[2] + T[13], z = T[2] * p[0] + T[6] * p[1] + T[10] * p[2] + T[14];
      return [x, z + offsetY, -y];
    }
    function centroidNearest(o, T) {                             /* on-surface point nearest the vertex centroid of a mesh */
      var P = o.src.P, c = [0, 0, 0], i, n = P.length / 3;
      for (i = 0; i < P.length; i += 3) { c[0] += P[i]; c[1] += P[i + 1]; c[2] += P[i + 2]; }
      return nearest(o, T, [c[0] / n, c[1] / n, c[2] / n]);
    }

    function setPoseT(t) {
      tNow = t;
      if (!ready) return;
      qNow = qAt(t);
      var T = fkAll(qNow);
      objs.forEach(function (o) {
        var Tl = T[o.link], M = m4mul(S2, Tl);
        o.m.set(M);
        o.nm.set([M[0], M[1], M[2], M[4], M[5], M[6], M[8], M[9], M[10]]);
      });
      var wy = T.right_wheel_link[14];                           /* wheel centre height above the hip (URDF z, mm) */
      offsetY = pack.wheelRadius - wy;
      TARGET_Y = (offsetY + 290) / 2;                              /* keep ground-to-gimbal-top centred for every leg length */
      objs.forEach(function (o) { o.m[13] += offsetY; });
      /* anchors for the markers: real surface points of the meshes (the right side faces the default camera) */
      var rear1 = centroidNearest(byId.right_rear1, T.right_rear1_link);
      var chassis = nearest(byId.base_plates, T.base_link, ANCHOR_CHASSIS);
      var gimbal = nearest(byId.pitch_body, T.gimbal_pitch_link, ANCHOR_GIMBAL);
      anchorsW = [
        { part: 'leg', p: rear1 }, { part: 'chassis', p: chassis }, { part: 'gimbal', p: gimbal }
      ];
      MOTORS.forEach(function (m) {
        var o = byId[m.mesh], Tl = T[o.link], p = m.ext ? extreme(o, Tl, m.ext) : nearest(o, Tl, m.t);
        var n = m.ext ? [0, 0, p.sign] : m.n, q = p.w || p;
        anchorsW.push({ part: m.part, p: q, n: dirW(Tl, n), motor: true });
      });
      invalidate();
    }
    /* motor markers (link frame, mm, URDF axes): n = outward direction of the face the marker sits on.
       hip: the four 98 x 51 x 98 mm DM8009-sized blocks of base_link; hub: outboard centre of each wheel (M3508 body);
       yaw / pitch: DM4310-sized bodies of the gimbal links; friction wheels: the symmetric pair beside the barrel entrance */
    var MOTORS = [
      { part: 'mot-hip', mesh: 'base_hipmotor', t: [89, -155, -35], n: [0, -1, 0] },
      { part: 'mot-hip', mesh: 'base_hipmotor', t: [-90, -155, -35], n: [0, -1, 0] },
      { part: 'mot-hip', mesh: 'base_hipmotor', t: [89, 155, -35], n: [0, 1, 0] },
      { part: 'mot-hip', mesh: 'base_hipmotor', t: [-90, 155, -35], n: [0, 1, 0] },
      { part: 'mot-hub', mesh: 'right_hubmotor', ext: 1 },
      { part: 'mot-hub', mesh: 'left_hubmotor', ext: 1 },
      { part: 'mot-yaw', mesh: 'yaw_motor', t: [32, 0, 95], n: [1, 0, 0] },
      { part: 'mot-pitch', mesh: 'pitch_motor', t: [-80, -23, 0], n: [0, -1, 0] },
      { part: 'mot-fric', mesh: 'fric_motor', t: [76, -57, 4], n: [0, -1, 0] },
      { part: 'mot-fric', mesh: 'fric_motor', t: [76, 57, 4], n: [0, 1, 0] }
    ];
    function extreme(o, T, tol) {                                /* hub motor: outboard-most vertex near the wheel axis */
      var P = o.src.P, best = -1, bi = 0, i;
      for (i = 0; i < P.length; i += 3) {
        if (Math.hypot(P[i], P[i + 1]) > 14) continue;
        if (Math.abs(P[i + 2]) > best) { best = Math.abs(P[i + 2]); bi = i; }
      }
      return { w: worldPt(T, [P[bi], P[bi + 1], P[bi + 2]]), sign: P[bi + 2] >= 0 ? 1 : -1 };
    }
    function dirW(T, n) {                                        /* link-frame direction -> scene direction */
      var x = T[0] * n[0] + T[4] * n[1] + T[8] * n[2], y = T[1] * n[0] + T[5] * n[1] + T[9] * n[2], z = T[2] * n[0] + T[6] * n[1] + T[10] * n[2];
      return [x, z, -y];
    }
    /* candidate positions on real flat plates of the CAD (link frame, mm): top deck of base_link, rear-top plate of the gimbal yaw link */
    var ANCHOR_CHASSIS = [107, 0, 60], ANCHOR_GIMBAL = [-10, 0, 98];   /* gimbal: top cover above the centre of the pitch assembly */

    /* ── state ── */
    var pal = PAL.light, selected = 0, hovered = 0, partHl = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    var yaw = .78, pitch = .36, auto = !!opts.autoRotate, speed = 0, lastInteract = -1e9, hoverIn = false, dragging = false;
    var width = 0, height = 0, dpr = 1, visible = true, running = false, lastT = 0, dirty = true, lost = false;
    var cam = [0, 0, 0], VP = null;
    var focus = null, TARGET_Y = 270, FOV = 30 * Math.PI / 180;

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
      var asp = width / height, R = focus ? focus.r : 420;
      var dist = R / (Math.tan(FOV / 2) * Math.min(1, asp)) * 1.02;
      var tg = focus ? focus.t : [0, TARGET_Y, 0];
      cam = [tg[0] + Math.cos(pitch) * Math.sin(yaw) * dist, tg[1] + Math.sin(pitch) * dist, tg[2] + Math.cos(pitch) * Math.cos(yaw) * dist];
      var V = lookAt(cam, tg, [0, 1, 0]);
      VP = mul(persp(FOV, asp, 200, 6000), V);
    }

    function bindMesh(o) {
      gl.bindBuffer(gl.ARRAY_BUFFER, o.pos); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, o.nrm); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, o.sm); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 0, 0);
    }

    function drawObjs(P, mode) {
      var U = P.u;
      objs.forEach(function (o) {
        bindMesh(o);
        gl.uniformMatrix4fv(U.uM, false, o.m); gl.uniformMatrix3fv(U.uN, false, o.nm);
        if (mode === 'pick') {
          gl.uniform3f(U.uId, o.part / 255, 0, 0);
        } else {
          gl.uniform3fv(U.uColor, colour(o.mat)); gl.uniform1f(U.uHl, partHl[o.part]);
          gl.uniform1f(U.uSpec, SPEC[o.mat] || .2);
        }
        gl.drawArrays(gl.TRIANGLES, 0, o.n);
      });
    }
    function drawOutlines(P) {
      var U = P.u, lc = hex(pal.line);
      gl.cullFace(gl.FRONT); gl.enable(gl.CULL_FACE);
      gl.uniform1f(U.uOutline, 1);
      gl.uniform2f(U.uPx, 1.5 * dpr / width * 2, 1.5 * dpr / height * 2);
      objs.forEach(function (o) {
        bindMesh(o);
        gl.uniformMatrix4fv(U.uM, false, o.m); gl.uniformMatrix3fv(U.uN, false, o.nm);
        var hl = partHl[o.part] * .8, ac = ACCENT;
        gl.uniform4f(U.uLine, lc[0] + (ac[0] - lc[0]) * hl, lc[1] + (ac[1] - lc[1]) * hl, lc[2] + (ac[2] - lc[2]) * hl, pal.lineA);
        gl.drawArrays(gl.TRIANGLES, 0, o.n);
      });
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
        var dist = Math.hypot(cam[0] - (focus ? focus.t[0] : 0), cam[1] - (focus ? focus.t[1] : TARGET_Y), cam[2] - (focus ? focus.t[2] : 0));
        gl.uniform1f(grnd.u.uPxMm, 1 / (height / (2 * Math.tan(FOV / 2) * dist)));
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.bindBuffer(gl.ARRAY_BUFFER, groundBuf); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
        gl.disableVertexAttribArray(1); gl.disableVertexAttribArray(2);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, groundIdx);
        gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
        gl.depthMask(true);
      }
      if (!ready) { if (mode === 'pick') gl.bindFramebuffer(gl.FRAMEBUFFER, null); return; }
      var Pg = mode === 'pick' ? pick : prog;
      gl.useProgram(Pg.p);
      gl.uniformMatrix4fv(Pg.u.uVP, false, VP);
      gl.uniform1f(Pg.u.uOutline, 0);
      if (mode !== 'pick') {
        var sky = hex(pal.sky), gnd = hex(pal.gnd);
        gl.uniform3fv(Pg.u.uSky, sky); gl.uniform3fv(Pg.u.uGnd, gnd);
        gl.uniform3fv(Pg.u.uCam, cam); gl.uniform3fv(Pg.u.uAccent, ACCENT);
        gl.disable(gl.BLEND);
        gl.disable(gl.CULL_FACE);
        drawObjs(Pg, 'draw');
        drawOutlines(Pg);
        gl.enable(gl.BLEND);
      } else {
        drawObjs(Pg, 'pick');
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.enable(gl.BLEND);
      }
    }

    function pickAt(cx, cy) {
      if (!width || !ready) return 0;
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
      for (var i = 1; i < NP; i++) if (Math.abs(partHl[i] - target(i)) > .01) return true;
      return false;
    }
    function hit(i, s) { return !!s && (i === s || PARENT[i] === s); }
    function target(i) { var a = hit(i, selected), b = hit(i, hovered); return (a ? .78 : 0) + (b && !a ? .38 : 0) + (b && a ? .1 : 0); }
    function kick() { if (!running && wantsLoop()) { running = true; lastT = 0; requestAnimationFrame(frame); } }
    function frame(t) {
      var dt = lastT ? Math.min(.05, (t - lastT) / 1000) : .016; lastT = t;
      var idle = (performance.now() - lastInteract) > 2400 && !hoverIn && !dragging;
      var goal = (auto && idle) ? opts.speed || .11 : 0;
      speed += (goal - speed) * Math.min(1, dt * 2.2);
      if (Math.abs(speed) < 1e-4 && !goal) speed = 0;
      yaw += speed * dt;
      var instant = opts.reduced && opts.reduced.matches;
      for (var i = 1; i < NP; i++) {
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

    function anchors() { return ready ? anchorsW : []; }
    function project(p) {
      if (!VP) cameraMatrix();
      var x = VP[0] * p[0] + VP[4] * p[1] + VP[8] * p[2] + VP[12], y = VP[1] * p[0] + VP[5] * p[1] + VP[9] * p[2] + VP[13],
        w = VP[3] * p[0] + VP[7] * p[1] + VP[11] * p[2] + VP[15];
      var r = canvas.getBoundingClientRect();
      return { x: (x / w * .5 + .5) * r.width, y: (1 - (y / w * .5 + .5)) * r.height };
    }

    /* lazy fetch of the mesh pack */
    function fetchPack() {
      var done = function (buf) {
        try { loadPack(buf); } catch (e) { failed = true; if (opts.onFail) opts.onFail(e); return; }
        if (opts.onReady) opts.onReady();
      };
      var fail = function (e) { failed = true; if (opts.onFail) opts.onFail(e || new Error('mesh load failed')); };
      if (window.fetch) {
        fetch(opts.meshUrl).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); }).then(done, fail);
      } else {
        var x = new XMLHttpRequest(); x.open('GET', opts.meshUrl); x.responseType = 'arraybuffer';
        x.onload = function () { if (x.status === 200 || x.status === 0) done(x.response); else fail(); };
        x.onerror = fail; x.send();
      }
    }

    theme();
    resize();
    if ('IntersectionObserver' in window) {
      var near = new IntersectionObserver(function (es) {
        if (es.some(function (e) { return e.isIntersecting; })) { near.disconnect(); fetchPack(); }
      }, { rootMargin: '50% 0px' });
      near.observe(canvas);
    } else fetchPack();
    return {
      /* P is the planar pose of the SVG view; the 3D model only needs the slider fraction P.t (0…1) */
      setPose: function (P) { setPoseT(P && P.t != null ? P.t : .5); },
      setSelected: function (name) { selected = PARTS[name] || 0; invalidate(); },
      setHover: function (name) { var id = PARTS[name] || 0; if (id !== hovered) { hovered = id; invalidate(); } },
      setAuto: function (v) { auto = !!v; speed = v ? speed : 0; if (v) touch(); invalidate(); },
      isAuto: function () { return auto; },
      isReady: function () { return ready; },
      yaw: function () { return yaw; },
      speed: function () { return speed; },
      interacting: function () { return hoverIn || dragging || (performance.now() - lastInteract) <= 2400; },
      anchors: anchors, project: project, redraw: invalidate, theme: theme,
      poke: touch, pickAt: pickAt,
      setView: function (y, p) { yaw = y; if (p != null) pitch = p; invalidate(); },
      /* debug / QA: zoom on a world point (scene mm) with the given radius; focusOn(null) restores the default framing */
      focusOn: function (t, r) { focus = t ? { t: t, r: r || 200 } : null; invalidate(); },
      camPos: function () { return cam; },
      linkPos: function (n) { var o = byId[n]; return [o.m[12], o.m[13], o.m[14]]; },
      wheelPos: function () { var o = byId.right_hub; return [o.m[12], o.m[13], o.m[14]]; },
      stats: function () { return { meshes: objs.length, tris: objs.reduce(function (s, o) { return s + o.n / 3; }, 0) }; }
    };
  }

  window.PWL_3D = { create: create };
})();
