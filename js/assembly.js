/* ============================================================
   SOMA — particle engine
   Hero drift field + the signature assembly sequence:
   noise → mocap skeleton → trajectory ribbons → robotic hand.
   Pure function of scroll progress: fully reversible.
   ============================================================ */

(function () {
  'use strict';

  var N = 1600;            // particle count for the assembly
  var DESIGN = 1000;       // square design space all targets are authored in

  /* Deterministic RNG so the cloud is identical every load */
  function mulberry32(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* Catmull-Rom sampling of a control polygon */
  function sampleCurve(ctrl, samples) {
    var out = [];
    var n = ctrl.length - 1;
    for (var i = 0; i < samples; i++) {
      var t = (i / (samples - 1)) * n;
      var i1 = Math.min(Math.floor(t), n - 1);
      var i0 = Math.max(i1 - 1, 0);
      var i2 = i1 + 1;
      var i3 = Math.min(i2 + 1, n);
      var u = t - i1;
      var p0 = ctrl[i0], p1 = ctrl[i1], p2 = ctrl[i2], p3 = ctrl[i3];
      var u2 = u * u, u3 = u2 * u;
      out.push([
        0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * u + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * u2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * u3),
        0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * u + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * u2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * u3)
      ]);
    }
    return out;
  }

  /* ---------------- TARGET A — raw point cloud ---------------- */

  function buildNoise(rand) {
    var pts = new Float32Array(N * 2);
    for (var i = 0; i < N; i++) {
      // mostly uniform scatter, with a few denser pockets so it reads as sensor noise
      var x, y;
      if (rand() < 0.3) {
        var cx = 200 + rand() * 600, cy = 200 + rand() * 600;
        x = cx + (rand() - 0.5) * 160;
        y = cy + (rand() - 0.5) * 160;
      } else {
        x = 60 + rand() * 880;
        y = 60 + rand() * 880;
      }
      pts[i * 2] = x;
      pts[i * 2 + 1] = y;
    }
    return pts;
  }

  /* ---------------- TARGET B — mocap skeleton ---------------- */

  var MARKERS = [
    [470, 195],            // 0 head (ring)
    [470, 268], [466, 335], [458, 455],          // 1 neck, 2 chest, 3 pelvis
    [482, 288], [566, 356], [654, 424], [700, 452], // 4-7 front arm: shoulder, elbow, wrist, hand
    [452, 292], [414, 386], [388, 466],          // 8-10 back arm
    [480, 455], [546, 610], [530, 758], [586, 768], // 11-14 front leg
    [442, 457], [418, 614], [398, 762], [450, 774]  // 15-18 back leg
  ];
  var BONES = [
    [0, 1], [1, 2], [2, 3],
    [1, 4], [4, 5], [5, 6], [6, 7],
    [1, 8], [8, 9], [9, 10],
    [3, 11], [11, 12], [12, 13], [13, 14],
    [3, 15], [15, 16], [16, 17], [17, 18]
  ];

  function buildSkeleton(rand) {
    var pts = new Float32Array(N * 2);
    for (var i = 0; i < N; i++) {
      var x, y;
      var r = rand();
      if (r < 0.1) {
        // head ring
        var a = rand() * Math.PI * 2;
        var rr = 24 + rand() * 7;
        x = MARKERS[0][0] + Math.cos(a) * rr;
        y = MARKERS[0][1] + Math.sin(a) * rr;
      } else if (r < 0.52) {
        // marker clusters
        var m = MARKERS[1 + Math.floor(rand() * (MARKERS.length - 1))];
        x = m[0] + (rand() - 0.5) * 22;
        y = m[1] + (rand() - 0.5) * 22;
      } else {
        // along bones
        var b = BONES[Math.floor(rand() * BONES.length)];
        var t = rand();
        x = MARKERS[b[0]][0] + (MARKERS[b[1]][0] - MARKERS[b[0]][0]) * t + (rand() - 0.5) * 9;
        y = MARKERS[b[0]][1] + (MARKERS[b[1]][1] - MARKERS[b[0]][1]) * t + (rand() - 0.5) * 9;
      }
      pts[i * 2] = x;
      pts[i * 2 + 1] = y;
    }
    return pts;
  }

  /* ---------------- TARGET C — trajectory ribbons ---------------- */

  var WRIST_PATH_CTRL = [
    [165, 300], [225, 430], [310, 595], [355, 640], [425, 500],
    [520, 335], [640, 295], [745, 355], [810, 510], [840, 630]
  ];

  function buildTrajectory(rand) {
    var center = sampleCurve(WRIST_PATH_CTRL, 400);
    var pts = new Float32Array(N * 2);
    var perRibbon = Math.ceil(N / 5);
    var offsets = [0, -17, 17, -34, 34];
    for (var i = 0; i < N; i++) {
      var ribbon = Math.floor(i / perRibbon);
      var k = (i % perRibbon) / perRibbon;
      var idx = Math.min(Math.floor(k * (center.length - 1)), center.length - 2);
      var p = center[idx], q = center[idx + 1];
      var dx = q[0] - p[0], dy = q[1] - p[1];
      var len = Math.sqrt(dx * dx + dy * dy) || 1;
      var nx = -dy / len, ny = dx / len;
      var off = offsets[ribbon] + (rand() - 0.5) * 8;
      pts[i * 2] = p[0] + nx * off;
      pts[i * 2 + 1] = p[1] + ny * off;
    }
    return { pts: pts, path: center };
  }

  /* ---------------- TARGET D — robotic hand (side-view gripper) ---------------- */
  /* Articulated chains: rest pose is the morph target; curl runs in the last
     stretch of scroll and folds the digits around the object via 2D FK. */

  /* the ball sits at the pinch centroid of the fully-curled digits
     (computed from the chain FK below) so the grasp actually wraps it */
  var OBJECT_C = [722, 621], OBJECT_R = 22;

  var CHAINS = [
    { // upper finger
      base: [574, 528], rest: -0.16, width: 26,
      segs: [{ len: 88, curl: 0.20 }, { len: 66, curl: 0.42 }, { len: 46, curl: 0.55 }]
    },
    { // middle finger
      base: [578, 568], rest: 0.02, width: 26,
      segs: [{ len: 80, curl: 0.16 }, { len: 58, curl: 0.36 }, { len: 38, curl: 0.5 }]
    },
    { // thumb (folds upward)
      base: [566, 636], rest: 0.34, width: 30,
      segs: [{ len: 78, curl: -0.3 }, { len: 56, curl: -0.42 }]
    }
  ];

  /* static outline polylines for forearm + palm */
  var STATIC_SHAPES = [
    // forearm: two rails + end cap
    [[250, 538], [430, 520]],
    [[250, 624], [430, 642]],
    [[250, 538], [250, 624]],
    // palm block
    [[430, 520], [560, 512], [592, 548], [598, 588], [592, 622], [560, 650], [430, 642]],
    [[430, 520], [430, 642]]
  ];

  /* FK: world frames for every segment of a chain at a given curl (0..1) */
  function chainFrames(chain, curl) {
    var ang = chain.rest;
    var ox = chain.base[0], oy = chain.base[1];
    var frames = [];
    for (var s = 0; s < chain.segs.length; s++) {
      ang += chain.segs[s].curl * curl;
      var c = Math.cos(ang), sn = Math.sin(ang);
      frames.push({ ox: ox, oy: oy, c: c, s: sn });
      ox += c * chain.segs[s].len;
      oy += sn * chain.segs[s].len;
    }
    return frames;
  }

  function buildHand(rand) {
    var pts = new Float32Array(N * 2);   // rest-pose positions (morph target)
    var meta = new Int16Array(N * 3);    // [kind, chainIdx, segIdx] kind: 0 static, 1 chain, 2 object
    var local = new Float32Array(N * 2); // segment-local coords for chain points

    // budget particles per region
    var i = 0;

    function staticPoint(shape) {
      var seg = Math.floor(rand() * (shape.length - 1));
      var t = rand();
      var p = shape[seg], q = shape[seg + 1];
      return [
        p[0] + (q[0] - p[0]) * t + (rand() - 0.5) * 6,
        p[1] + (q[1] - p[1]) * t + (rand() - 0.5) * 6
      ];
    }

    var nStatic = 540, nObject = 240;
    var nChainTotal = N - nStatic - nObject;
    var chainBudget = [Math.round(nChainTotal * 0.36), Math.round(nChainTotal * 0.34), 0];
    chainBudget[2] = nChainTotal - chainBudget[0] - chainBudget[1];

    // static shell (forearm + palm)
    var perim = [];
    var total = 0;
    STATIC_SHAPES.forEach(function (s) {
      var L = 0;
      for (var k = 0; k < s.length - 1; k++) {
        L += Math.hypot(s[k + 1][0] - s[k][0], s[k + 1][1] - s[k][1]);
      }
      total += L; perim.push(L);
    });
    for (var si = 0; si < STATIC_SHAPES.length; si++) {
      var count = Math.round(nStatic * perim[si] / total);
      for (var k = 0; k < count && i < N; k++, i++) {
        var p = staticPoint(STATIC_SHAPES[si]);
        pts[i * 2] = p[0]; pts[i * 2 + 1] = p[1];
        meta[i * 3] = 0;
      }
    }

    // articulated digits — capsule outlines, points stored in segment-local space
    for (var ci = 0; ci < CHAINS.length; ci++) {
      var chain = CHAINS[ci];
      var frames = chainFrames(chain, 0);
      var lens = chain.segs.map(function (s) { return s.len; });
      var lenSum = lens.reduce(function (a, b) { return a + b; }, 0);
      for (var k2 = 0; k2 < chainBudget[ci] && i < N; k2++, i++) {
        // pick a segment proportional to its length
        var pickL = rand() * lenSum, segIdx = 0;
        while (pickL > lens[segIdx] && segIdx < lens.length - 1) { pickL -= lens[segIdx]; segIdx++; }
        var w = chain.width * (1 - segIdx * 0.18);
        var lx, ly;
        if (segIdx === chain.segs.length - 1 && rand() < 0.25) {
          // rounded tip cap
          var a = -Math.PI / 2 + rand() * Math.PI;
          lx = lens[segIdx] + Math.cos(a) * (w / 2);
          ly = Math.sin(a) * (w / 2);
        } else {
          lx = rand() * lens[segIdx];
          ly = (rand() < 0.5 ? -1 : 1) * (w / 2) + (rand() - 0.5) * 5;
        }
        local[i * 2] = lx; local[i * 2 + 1] = ly;
        var f = frames[segIdx];
        pts[i * 2] = f.ox + f.c * lx - f.s * ly;
        pts[i * 2 + 1] = f.oy + f.s * lx + f.c * ly;
        meta[i * 3] = 1; meta[i * 3 + 1] = ci; meta[i * 3 + 2] = segIdx;
      }
    }

    // the object being grasped — a dense ring + sparse fill
    for (; i < N; i++) {
      var ang2 = rand() * Math.PI * 2;
      var rr = rand() < 0.7 ? OBJECT_R : OBJECT_R * (0.35 + rand() * 0.5);
      pts[i * 2] = OBJECT_C[0] + Math.cos(ang2) * rr;
      pts[i * 2 + 1] = OBJECT_C[1] + Math.sin(ang2) * rr;
      meta[i * 3] = 2;
    }

    return { pts: pts, meta: meta, local: local };
  }

  /* ============================================================
     ASSEMBLY SCENE
     ============================================================ */

  // phase windows over global progress p
  var SEG = [
    { from: 0.02, to: 0.30 },  // A -> B
    { from: 0.36, to: 0.60 },  // B -> C
    { from: 0.64, to: 0.86 }   // C -> D
  ];
  var CURL = { from: 0.88, to: 1.0 };

  function initAssembly(canvas) {
    var ctx = canvas.getContext('2d');
    var rand = mulberry32(20260612);

    var A = buildNoise(rand);
    var B = buildSkeleton(rand);
    var Ctarget = buildTrajectory(rand);
    var D = buildHand(rand);
    var targets = [A, B, Ctarget.pts, D.pts];

    var sizes = new Float32Array(N);
    var stagger = new Float32Array(N);
    for (var i = 0; i < N; i++) {
      sizes[i] = 1.4 + rand() * 1.3;
      stagger[i] = rand();
    }

    var progress = 0, shown = -1;
    var dpr = 1, W = 0, H = 0, scale = 1, offX = 0, offY = 0;
    var raf = null, running = false;

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = canvas.clientWidth; H = canvas.clientHeight;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // keep the cloud clear of the section header (top) and caption (bottom)
      var topPad = Math.min(175, H * 0.2);
      var botPad = Math.min(110, H * 0.14);
      var availH = Math.max(H - topPad - botPad, 220);
      var fit = Math.min(W * 0.92, availH) / DESIGN;
      scale = fit;
      offX = (W - DESIGN * fit) / 2;
      offY = topPad + (availH - DESIGN * fit) / 2;
      shown = -1; // force redraw
    }

    function tx(x) { return offX + x * scale; }
    function ty(y) { return offY + y * scale; }

    /* local progress of morph segment k at global p (0 before, 1 after) */
    function segT(p, k) {
      return clamp((p - SEG[k].from) / (SEG[k].to - SEG[k].from), 0, 1);
    }

    function particlePos(i, p, frames) {
      // which pair of targets are we between?
      var fromIdx = 0, t = 0;
      if (p >= SEG[2].from) { fromIdx = 2; t = segT(p, 2); }
      else if (p >= SEG[1].from) { fromIdx = 1; t = segT(p, 1); }
      else { fromIdx = 0; t = segT(p, 0); }

      // sweep the morph across the swarm
      var ti = easeInOutCubic(clamp(t * 1.35 - stagger[i] * 0.35, 0, 1));

      var ax = targets[fromIdx][i * 2], ay = targets[fromIdx][i * 2 + 1];
      var bx = targets[fromIdx + 1][i * 2], by = targets[fromIdx + 1][i * 2 + 1];

      // articulated override: once we're in the hand, chain points follow FK
      if (fromIdx === 2 && D.meta[i * 3] === 1) {
        var ci = D.meta[i * 3 + 1], si = D.meta[i * 3 + 2];
        var f = frames[ci][si];
        var lx = D.local[i * 2], ly = D.local[i * 2 + 1];
        bx = f.ox + f.c * lx - f.s * ly;
        by = f.oy + f.s * lx + f.c * ly;
      }

      return [ax + (bx - ax) * ti, ay + (by - ay) * ti];
    }

    function render() {
      var p = progress;
      shown = p;

      // soft trail fill in the section's ceramic tone
      // (repainted every frame so trails keep decaying when scroll rests)
      ctx.fillStyle = 'rgba(241, 240, 236, 0.26)';
      ctx.fillRect(0, 0, W, H);

      var curl = easeInOutCubic(clamp((p - CURL.from) / (CURL.to - CURL.from), 0, 1));
      var frames = CHAINS.map(function (c) { return chainFrames(c, curl); });

      // bones fade in as the skeleton lands, fade out as it dissolves
      var boneAlpha = 0;
      if (p < SEG[1].from + 0.06) {
        boneAlpha = Math.pow(segT(p, 0), 3) * (1 - clamp((p - SEG[1].from) / 0.06, 0, 1));
      }
      if (boneAlpha > 0.01) {
        ctx.strokeStyle = 'rgba(104, 102, 96, ' + (0.5 * boneAlpha) + ')';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (var b = 0; b < BONES.length; b++) {
          var m0 = MARKERS[BONES[b][0]], m1 = MARKERS[BONES[b][1]];
          ctx.moveTo(tx(m0[0]), ty(m0[1]));
          ctx.lineTo(tx(m1[0]), ty(m1[1]));
        }
        ctx.stroke();
      }

      // particles
      ctx.fillStyle = 'rgba(26, 25, 22, 0.72)';
      ctx.beginPath();
      for (var i = 0; i < N; i++) {
        var pos = particlePos(i, p, frames);
        var x = tx(pos[0]), y = ty(pos[1]);
        var r = sizes[i] * (scale * 1.45);
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, Math.PI * 2);
      }
      ctx.fill();

      // the live wrist trajectory inks on in servo orange during phase C
      // (drawn above the swarm so the trace stays visible)
      var trajT = segT(p, 1);
      var trajFade = 1 - Math.pow(segT(p, 2), 1.5);
      if (trajT > 0.02 && trajFade > 0.02) {
        var path = Ctarget.path;
        var upTo = Math.max(2, Math.floor(trajT * path.length));
        ctx.strokeStyle = 'rgba(43, 63, 216, ' + (0.9 * trajFade) + ')';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(tx(path[0][0]), ty(path[0][1]));
        for (var k = 1; k < upTo; k++) ctx.lineTo(tx(path[k][0]), ty(path[k][1]));
        ctx.stroke();
        // live head of the trace
        if (trajT < 1) {
          var hp = path[upTo - 1];
          ctx.fillStyle = 'rgba(43, 63, 216, ' + trajFade + ')';
          ctx.beginPath();
          ctx.arc(tx(hp[0]), ty(hp[1]), 4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // grasp confirmation stamp
      if (curl > 0.9) {
        var alpha = (curl - 0.9) / 0.1;
        ctx.strokeStyle = 'rgba(43, 63, 216, ' + alpha + ')';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(tx(OBJECT_C[0]), ty(OBJECT_C[1]), (OBJECT_R + 18) * scale, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(43, 63, 216, ' + alpha + ')';
        ctx.font = (11 * Math.max(scale, 0.7)) + 'px "Fragment Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText('GRASP / t=00:04.32', tx(OBJECT_C[0]), ty(OBJECT_C[1] + OBJECT_R + 42));
      }
    }

    function loop() {
      render();
      if (running) raf = requestAnimationFrame(loop);
    }

    resize();
    window.addEventListener('resize', resize);

    return {
      setProgress: function (p) { progress = clamp(p, 0, 1); },
      start: function () { if (!running) { running = true; raf = requestAnimationFrame(loop); } },
      stop: function () { running = false; if (raf) cancelAnimationFrame(raf); raf = null; },
      renderOnce: function () { shown = -1; render(); },
      /* phase index for captions/rail: 0..3 */
      phaseAt: function (p) {
        if (p < SEG[0].to) return 0;
        if (p < SEG[1].to) return 1;
        if (p < SEG[2].to - 0.04) return 2;
        return 3;
      }
    };
  }

  /* ============================================================
     HERO — INTERACTIVE ROBOTIC HAND
     A five-finger machined hand tracks the visitor's cursor:
     fingertips hover at the pointer, fingers extend to reach,
     breathe at rest, ripple while idling, and close into a fist
     as the hero scrolls away. Ambient mocap dots drift behind.
     ============================================================ */

  function initHero(canvas) {
    var ctx = canvas.getContext('2d');
    var rand = mulberry32(424242);

    var INK = 'rgba(26, 25, 22, 0.92)';
    var BONE = 'rgba(241, 240, 236, 1)';
    var ACCENT = 'rgba(43, 63, 216, ';

    /* ambient dots */
    var COUNT = 130;
    var px = new Float32Array(COUNT), py = new Float32Array(COUNT);
    var vx = new Float32Array(COUNT), vy = new Float32Array(COUNT);
    var sz = new Float32Array(COUNT);
    for (var i = 0; i < COUNT; i++) {
      px[i] = rand() * 2000; py[i] = rand() * 1400;
      var a0 = rand() * Math.PI * 2, sp = 0.06 + rand() * 0.18;
      vx[i] = Math.cos(a0) * sp; vy[i] = Math.sin(a0) * sp;
      sz[i] = 0.9 + rand() * 1.5;
    }

    /* hand description — all geometry in palm-local units of S,
       origin at the wrist, fingers extending up (-y) */
    var FINGERS = [
      { kx: -0.32, ky: -0.99, splay: -0.10, segs: [0.40, 0.28, 0.20], w: 0.115, curlMul: 0.45 }, // index — stays pointing
      { kx: -0.11, ky: -1.02, splay: -0.02, segs: [0.44, 0.31, 0.22], w: 0.120, curlMul: 1.00 },
      { kx:  0.10, ky: -1.00, splay:  0.06, segs: [0.41, 0.29, 0.20], w: 0.112, curlMul: 1.05 },
      { kx:  0.30, ky: -0.95, splay:  0.16, segs: [0.30, 0.21, 0.16], w: 0.100, curlMul: 1.10 }  // pinky
    ];
    var THUMB = { kx: -0.38, ky: -0.30, dir: -2.45, segs: [0.36, 0.27], w: 0.13 };
    var PALM = [
      [-0.34, 0.00], [0.34, 0.00], [0.44, -0.50], [0.41, -0.93],
      [0.20, -0.99], [-0.22, -1.02], [-0.41, -0.96], [-0.40, -0.45]
    ];
    var BEND = [0.62, 1.05, 1.30];   // radians of fold per segment at curl=1

    /* state */
    var S = 240;
    var palm = { x: 0, y: 0 };
    var theta = -0.08, thetaT = -0.08;
    var curl = 0.12;                  // smoothed master curl
    var mouse = { x: null, y: null, at: -1e9 };
    var goal = { x: 0, y: 0 };
    var scrollP = 0;
    var trail = [];
    var clock = 0;
    var lastIndexTip = { x: 0, y: 0 };
    var dpr = 1, W = 0, H = 0, raf = null, running = false;

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = canvas.clientWidth; H = canvas.clientHeight;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = BONE;
      ctx.fillRect(0, 0, W, H);
      S = clamp(Math.min(W, H) * 0.30, 150, 300);
      palm.x = W * 0.68; palm.y = H * 0.78;
      goal.x = W * 0.66; goal.y = H * 0.30;
    }

    window.addEventListener('pointermove', function (e) {
      mouse.x = e.clientX; mouse.y = e.clientY; mouse.at = clock;
    }, { passive: true });

    function rot(x, y, c, s) { return [x * c - y * s, x * s + y * c]; }
    function world(lx, ly) {
      var c = Math.cos(theta), s = Math.sin(theta);
      var p = rot(lx * S, ly * S, c, s);
      return [palm.x + p[0], palm.y + p[1]];
    }

    /* one finger's joint chain in world space, with foreshortened curl */
    function fingerChain(f, c) {
      var pts = [world(f.kx, f.ky)];
      var dir = theta + f.splay - Math.PI / 2;
      var x = pts[0][0], y = pts[0][1];
      for (var j = 0; j < f.segs.length; j++) {
        var fold = Math.min(c * BEND[j], 1.38);
        var L = f.segs[j] * S * Math.max(Math.cos(fold), 0.22);
        dir += c * 0.10 * (j + 1) * (f.splay >= 0 ? 1 : -1); // slight organic drift
        x += Math.cos(dir) * L;
        y += Math.sin(dir) * L;
        pts.push([x, y]);
      }
      return pts;
    }

    function thumbChain(ct) {
      var pts = [world(THUMB.kx, THUMB.ky)];
      var dir = theta + THUMB.dir + ct * 0.8;   // curl swings the thumb inward
      var x = pts[0][0], y = pts[0][1];
      for (var j = 0; j < THUMB.segs.length; j++) {
        var L = THUMB.segs[j] * S * Math.max(Math.cos(ct * (0.5 + 0.5 * j)), 0.3);
        x += Math.cos(dir) * L;
        y += Math.sin(dir) * L;
        pts.push([x, y]);
        dir += ct * 0.35;
      }
      return pts;
    }

    function railSegment(p, q, w) {
      var dx = q[0] - p[0], dy = q[1] - p[1];
      var len = Math.sqrt(dx * dx + dy * dy) || 1;
      var nx = -dy / len * w, ny = dx / len * w;
      ctx.moveTo(p[0] + nx, p[1] + ny); ctx.lineTo(q[0] + nx, q[1] + ny);
      ctx.moveTo(p[0] - nx, p[1] - ny); ctx.lineTo(q[0] - nx, q[1] - ny);
    }

    function joint(x, y, r) {
      ctx.fillStyle = BONE;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(x, y, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }

    function drawHand() {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.6;
      ctx.lineJoin = 'round';

      // forearm rails from the lower-right edge to the wrist
      var anchor = [Math.max(W * 0.94, palm.x + S * 1.2), H + 60];
      var wrist = world(0, 0.06);
      ctx.beginPath();
      railSegment(anchor, wrist, S * 0.17);
      ctx.stroke();

      // wrist flange — bolt circle
      ctx.fillStyle = BONE;
      ctx.beginPath();
      ctx.arc(wrist[0], wrist[1], S * 0.115, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      for (var b = 0; b < 6; b++) {
        var ba = theta + b * Math.PI / 3;
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.arc(wrist[0] + Math.cos(ba) * S * 0.07, wrist[1] + Math.sin(ba) * S * 0.07, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }

      // palm plate
      ctx.fillStyle = 'rgba(241, 240, 236, 0.85)';
      ctx.beginPath();
      var p0 = world(PALM[0][0], PALM[0][1]);
      ctx.moveTo(p0[0], p0[1]);
      for (var v = 1; v < PALM.length; v++) {
        var pv = world(PALM[v][0], PALM[v][1]);
        ctx.lineTo(pv[0], pv[1]);
      }
      ctx.closePath();
      ctx.fill(); ctx.stroke();

      // knuckle seam
      ctx.beginPath();
      var s0 = world(-0.41, -0.88), s1 = world(0.41, -0.84);
      ctx.moveTo(s0[0], s0[1]); ctx.lineTo(s1[0], s1[1]);
      ctx.stroke();

      // palm servo hub — echoes the wordmark
      var hub = world(0, -0.50);
      ctx.fillStyle = BONE;
      ctx.beginPath();
      ctx.arc(hub[0], hub[1], S * 0.15, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = ACCENT + '0.9)';
      ctx.beginPath();
      ctx.arc(hub[0], hub[1], S * 0.045, 0, Math.PI * 2);
      ctx.fill();

      // fingers
      var ripple = Math.max(0, Math.sin(clock * 0.8));
      for (var fi = 0; fi < FINGERS.length; fi++) {
        var f = FINGERS[fi];
        var idleWave = (mouse.x === null || clock - mouse.at >= 2.5)
          ? Math.max(0, Math.sin(clock * 2.2 - fi * 0.55)) * 0.16 * ripple : 0;
        var c = clamp(curl * f.curlMul + idleWave, 0.02, 1);
        var chain = fingerChain(f, c);
        ctx.strokeStyle = INK;
        ctx.beginPath();
        for (var j = 0; j < chain.length - 1; j++) {
          railSegment(chain[j], chain[j + 1], S * f.w * (1 - j * 0.18) * 0.5);
        }
        ctx.stroke();
        // tip cap
        var tip = chain[chain.length - 1], prev = chain[chain.length - 2];
        var ta = Math.atan2(tip[1] - prev[1], tip[0] - prev[0]);
        ctx.beginPath();
        ctx.arc(tip[0], tip[1], S * f.w * 0.32, ta - Math.PI / 2, ta + Math.PI / 2);
        ctx.stroke();
        // joints
        for (var k = 0; k < chain.length - 1; k++) {
          ctx.strokeStyle = INK;
          joint(chain[k][0], chain[k][1], S * f.w * (0.42 - k * 0.06));
        }
        // fingertip sensor pad — alive while extended
        if (c < 0.5) {
          ctx.fillStyle = ACCENT + (0.85 * (1 - c * 2)) + ')';
          ctx.beginPath();
          ctx.arc(tip[0], tip[1], 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
        if (fi === 0) lastIndexTip = { x: tip[0], y: tip[1] };
      }

      // thumb
      var ct = clamp(0.18 + curl * 0.8, 0, 1);
      var tchain = thumbChain(ct);
      ctx.strokeStyle = INK;
      ctx.beginPath();
      for (var tj = 0; tj < tchain.length - 1; tj++) {
        railSegment(tchain[tj], tchain[tj + 1], S * THUMB.w * (1 - tj * 0.2) * 0.5);
      }
      ctx.stroke();
      var ttip = tchain[tchain.length - 1], tprev = tchain[tchain.length - 2];
      var tta = Math.atan2(ttip[1] - tprev[1], ttip[0] - tprev[0]);
      ctx.beginPath();
      ctx.arc(ttip[0], ttip[1], S * THUMB.w * 0.32, tta - Math.PI / 2, tta + Math.PI / 2);
      ctx.stroke();
      ctx.strokeStyle = INK;
      joint(tchain[0][0], tchain[0][1], S * 0.055);
      joint(tchain[1][0], tchain[1][1], S * 0.045);
    }

    function currentGoal() {
      // idle: slow patrol over the right half of the hero
      var gx = W * 0.62 + Math.sin(clock * 0.40) * W * 0.13;
      var gy = H * 0.34 + Math.sin(clock * 0.73 + 1.2) * H * 0.12;
      if (mouse.x !== null && clock - mouse.at < 2.5) {
        var rect = canvas.getBoundingClientRect();
        gx = mouse.x - rect.left;
        gy = mouse.y - rect.top;
      }
      gy += scrollP * H * 0.55;     // the hand sinks with the page
      return [clamp(gx, W * 0.12, W * 0.96), clamp(gy, H * 0.06, H * 1.1)];
    }

    function step() {
      clock += 1 / 60;

      ctx.fillStyle = 'rgba(241, 240, 236, 0.35)';
      ctx.fillRect(0, 0, W, H);

      // ambient dots
      ctx.fillStyle = 'rgba(26, 25, 22, 0.30)';
      for (var i = 0; i < COUNT; i++) {
        px[i] += vx[i]; py[i] += vy[i];
        if (px[i] < -10) px[i] = W + 10; if (px[i] > W + 10) px[i] = -10;
        if (py[i] < -10) py[i] = H + 10; if (py[i] > H + 10) py[i] = -10;
        ctx.beginPath();
        ctx.arc(px[i], py[i], sz[i], 0, Math.PI * 2);
        ctx.fill();
      }

      var g = currentGoal();
      goal.x += (g[0] - goal.x) * 0.08;
      goal.y += (g[1] - goal.y) * 0.08;

      // palm hangs below the goal so the fingertips hover at it
      var tx = goal.x + Math.sin(theta) * S * 1.9;
      var ty = goal.y + Math.cos(theta) * S * 1.9;
      var pvx = (tx - palm.x) * 0.075;
      palm.x += pvx;
      palm.y += (ty - palm.y) * 0.075;

      // lean into horizontal motion
      thetaT = clamp(pvx * 0.05, -0.22, 0.22);
      theta += (thetaT - theta) * 0.06;

      // master curl: breathe at rest, extend on reach, fist on scroll
      var dx = goal.x - lastIndexTip.x, dy = goal.y - lastIndexTip.y;
      var reachDist = Math.sqrt(dx * dx + dy * dy);
      var curlT = 0.14 + 0.05 * Math.sin(clock * 1.1);
      if (reachDist > S * 0.9) curlT = 0.04;
      curlT = clamp(curlT + scrollP * 0.95, 0, 1);
      curl += (curlT - curl) * 0.07;

      // index fingertip trace
      trail.push({ x: lastIndexTip.x, y: lastIndexTip.y });
      if (trail.length > 70) trail.shift();
      if (trail.length > 2) {
        for (var t = 1; t < trail.length; t++) {
          ctx.strokeStyle = ACCENT + (0.5 * t / trail.length) + ')';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(trail[t - 1].x, trail[t - 1].y);
          ctx.lineTo(trail[t].x, trail[t].y);
          ctx.stroke();
        }
      }

      drawHand();

      // the goal the hand is chasing
      ctx.strokeStyle = ACCENT + '0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(goal.x, goal.y, 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(goal.x - 16, goal.y); ctx.lineTo(goal.x - 6, goal.y);
      ctx.moveTo(goal.x + 6, goal.y); ctx.lineTo(goal.x + 16, goal.y);
      ctx.moveTo(goal.x, goal.y - 16); ctx.lineTo(goal.x, goal.y - 6);
      ctx.moveTo(goal.x, goal.y + 6); ctx.lineTo(goal.x, goal.y + 16);
      ctx.stroke();

      if (running) raf = requestAnimationFrame(step);
    }

    resize();
    window.addEventListener('resize', resize);

    return {
      start: function () { if (!running) { running = true; raf = requestAnimationFrame(step); } },
      stop: function () { running = false; if (raf) cancelAnimationFrame(raf); raf = null; },
      setScroll: function (p) { scrollP = clamp(p, 0, 1); },
      wrist: function () { return { x: lastIndexTip.x, y: lastIndexTip.y }; },
      renderOnce: function () {
        ctx.fillStyle = BONE;
        ctx.fillRect(0, 0, W, H);
        palm.x = W * 0.66; palm.y = H * 0.34 + S * 1.9;
        goal.x = W * 0.66; goal.y = H * 0.34;
        drawHand();
      }
    };
  }

  window.SomaParticles = { initAssembly: initAssembly, initHero: initHero };
})();
