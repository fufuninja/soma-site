/* ============================================================
   SOMA — scroll choreography
   Lenis smooth scroll + GSAP ScrollTrigger drive every scene.
   ============================================================ */

(function () {
  'use strict';

  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // pinned scenes + smooth scroll make browser scroll-restoration feel broken
  // (Lenis animates the whole catch-up); always start the story from the top
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

  document.getElementById('footer-date').textContent = new Date().toISOString().slice(0, 10);

  /* ---------- word splitter (preserves <em> runs) ---------- */
  function splitWords(el) {
    var spans = [];
    function walk(node) {
      var children = Array.prototype.slice.call(node.childNodes);
      children.forEach(function (child) {
        if (child.nodeType === Node.TEXT_NODE) {
          var frag = document.createDocumentFragment();
          var parts = child.textContent.split(/(\s+)/);
          parts.forEach(function (part) {
            if (!part) return;
            if (/^\s+$/.test(part)) {
              frag.appendChild(document.createTextNode(part));
            } else {
              var s = document.createElement('span');
              s.className = 'w';
              s.textContent = part;
              frag.appendChild(s);
              spans.push(s);
            }
          });
          node.replaceChild(frag, child);
        } else if (child.nodeType === Node.ELEMENT_NODE) {
          walk(child);
        }
      });
    }
    walk(el);
    return spans;
  }

  /* ---------- generated SVG content (traces + tactile grid) ---------- */

  function buildTraces() {
    function signal(x) {
      return 150 + 80 * Math.sin(x / 140) + 22 * Math.sin(x / 47 + 1.3);
    }
    var clean = [];
    for (var x = 0; x <= 1200; x += 6) clean.push(x + ',' + signal(x).toFixed(1));
    document.getElementById('trace-clean').setAttribute('points', clean.join(' '));

    var noisy = [];
    var seed = 7;
    function jitter() { seed = (seed * 16807) % 2147483647; return (seed / 2147483647) - 0.5; }
    for (var nx = 0; nx <= 1200; nx += 26) {
      noisy.push(nx + ',' + (signal(nx) + jitter() * 90).toFixed(1));
    }
    document.getElementById('trace-noisy').setAttribute('points', noisy.join(' '));
  }

  function buildTactileGrid() {
    var svg = document.querySelector('.tactile-grid');
    if (!svg) return null;
    var NS = 'http://www.w3.org/2000/svg';
    var cells = [];
    for (var row = 0; row < 8; row++) {
      for (var col = 0; col < 12; col++) {
        var c = document.createElementNS(NS, 'circle');
        var cx = 36 + col * 19, cy = 32 + row * 19;
        c.setAttribute('cx', cx);
        c.setAttribute('cy', cy);
        c.setAttribute('r', 1.4);
        c.setAttribute('fill', 'currentColor');
        svg.appendChild(c);
        cells.push({ el: c, x: cx, y: cy });
      }
    }
    var label = document.createElementNS(NS, 'text');
    label.setAttribute('x', 36);
    label.setAttribute('y', 188);
    label.setAttribute('class', 'mono-svg');
    label.textContent = 'TAXEL FIELD — 1 KHZ';
    svg.appendChild(label);

    var t = 0, raf = null, running = false;
    function renderFrame() {
      var px = 150 + 75 * Math.sin(t * 0.7);
      var py = 95 + 45 * Math.sin(t * 1.13 + 1.2);
      for (var i = 0; i < cells.length; i++) {
        var d2 = (cells[i].x - px) * (cells[i].x - px) + (cells[i].y - py) * (cells[i].y - py);
        var k = Math.exp(-d2 / 2300);
        cells[i].el.setAttribute('r', (1.4 + 5.2 * k).toFixed(2));
        cells[i].el.setAttribute('fill', k > 0.55 ? '#2B3FD8' : 'currentColor');
        cells[i].el.setAttribute('opacity', (0.35 + 0.65 * k).toFixed(2));
      }
    }
    function step() {
      t += 0.016;
      renderFrame();
      if (running) raf = requestAnimationFrame(step);
    }
    return {
      start: function () { if (!running) { running = true; raf = requestAnimationFrame(step); } },
      stop: function () { running = false; if (raf) cancelAnimationFrame(raf); raf = null; },
      renderOnce: function () { t = 2.4; renderFrame(); }
    };
  }

  /* ============================================================
     REDUCED MOTION — static page, everything legible
     ============================================================ */

  if (reduceMotion) {
    document.documentElement.classList.add('reduced');
    buildTraces();
    var rmTactile = buildTactileGrid();
    if (rmTactile) rmTactile.renderOnce();
    document.querySelectorAll('.count').forEach(function (el) {
      var dec = parseInt(el.dataset.decimals || '0', 10);
      el.textContent = parseFloat(el.dataset.count).toFixed(dec);
    });
    document.querySelector('.fidelity__pane--clean').style.clipPath = 'inset(0 0 0 0)';
    if (window.SomaParticles) {
      var rmCanvas = document.getElementById('assembly-canvas');
      if (rmCanvas) {
        var rmScene = window.SomaParticles.initAssembly(rmCanvas);
        rmScene.setProgress(1);
        rmScene.renderOnce();
        document.querySelectorAll('.assembly__phase').forEach(function (el) { el.classList.add('is-active'); });
      }
    }
    // the hero canvas is handled by hero3d.js (renders one static frame)
    return;
  }

  /* ============================================================
     SMOOTH SCROLL
     ============================================================ */

  gsap.registerPlugin(ScrollTrigger);

  var lenis = new Lenis({ lerp: 0.09, wheelMultiplier: 1 });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add(function (time) { lenis.raf(time * 1000); });
  gsap.ticker.lagSmoothing(0);

  // smooth anchor navigation (hands focus to the target for keyboard users)
  document.querySelectorAll('a[href^="#"]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      var target = document.querySelector(a.getAttribute('href'));
      if (target) {
        e.preventDefault();
        lenis.scrollTo(target, {
          offset: -150,   // clear the fixed header with comfortable breathing room
          duration: 1.6,
          onComplete: function () {
            target.setAttribute('tabindex', '-1');
            target.focus({ preventScroll: true });
          }
        });
      }
    });
  });

  /* ============================================================
     HUD READOUT
     ============================================================ */

  var hudY = document.getElementById('hud-y');
  var hudSec = document.getElementById('hud-sec');
  var hudTheta = document.getElementById('hud-theta');
  var heroWrist = document.getElementById('hero-wrist');
  var sections = Array.prototype.slice.call(document.querySelectorAll('[data-section]'));

  lenis.on('scroll', function (e) {
    var y = Math.round(e.scroll != null ? e.scroll : window.scrollY);
    hudY.textContent = 'Y:' + String(y).padStart(6, '0');
    hudTheta.textContent = 'θ:' + ((y * 0.073) % 360).toFixed(1) + '°';
    var current = '00';
    for (var i = 0; i < sections.length; i++) {
      if (sections[i].getBoundingClientRect().top <= window.innerHeight * 0.5) {
        current = sections[i].getAttribute('data-section');
      }
    }
    hudSec.textContent = 'SEC:' + current;
  });

  /* ============================================================
     HERO
     ============================================================ */

  // the 3D hand lives in hero3d.js (module); we exchange scroll progress and
  // fingertip telemetry through two globals so load order never matters
  var wristFrame = 0;
  gsap.ticker.add(function () {
    if (!heroWrist || (wristFrame++ % 6) !== 0) return;
    var w = window.__somaHeroWrist;
    if (w) heroWrist.textContent = 'WRIST / X ' + w.x.toFixed(1) + ' Y ' + w.y.toFixed(1);
  });

  var heroTl = gsap.timeline({ defaults: { ease: 'power4.out' } });
  heroTl
    .to('.hero__kicker', { opacity: 1, duration: 0.9 }, 0.2)
    .to('.hero__line > span', { y: 0, duration: 1.4, stagger: 0.14 }, 0.35)
    .to('.hero__sub', { opacity: 1, duration: 1.1 }, 0.95)
    .to('.hero__cta', { opacity: 1, duration: 1.1 }, 1.1)
    .to('.hero__hudlabel', { opacity: 1, duration: 1, stagger: 0.15 }, 1.2)
    .to('.hero__scrollcue', { opacity: 1, duration: 1 }, 1.45);

  // parallax shear on exit
  gsap.to('.hero__content', {
    y: -90,
    opacity: 0,
    ease: 'none',
    scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom 35%', scrub: 0.6 }
  });
  gsap.to('.hero__canvas', {
    y: 120,
    ease: 'none',
    scrollTrigger: {
      trigger: '.hero',
      start: 'top top',
      end: 'bottom top',
      scrub: 0.8,
      onUpdate: function (self) { window.__somaHeroScroll = self.progress; }
    }
  });

  /* ============================================================
     SECTION CHROME — rules draw in
     ============================================================ */

  gsap.utils.toArray('.section-head__rule').forEach(function (rule) {
    gsap.from(rule, {
      scaleX: 0,
      duration: 1.3,
      ease: 'power4.out',
      scrollTrigger: { trigger: rule, start: 'top 85%' }
    });
  });

  /* ============================================================
     01 / THESIS
     ============================================================ */

  var thesisWords = splitWords(document.getElementById('thesis-text'));
  gsap.to(thesisWords, {
    opacity: 1,
    ease: 'none',
    stagger: 0.06,
    scrollTrigger: {
      trigger: '#thesis-text',
      start: 'top 78%',
      end: 'bottom 45%',
      scrub: 0.5
    }
  });

  /* counters — shared by thesis + scale */
  document.querySelectorAll('.count').forEach(function (el) {
    var target = parseFloat(el.dataset.count);
    var dec = parseInt(el.dataset.decimals || '0', 10);
    var proxy = { v: 0 };
    ScrollTrigger.create({
      trigger: el,
      start: 'top 88%',
      once: true,
      onEnter: function () {
        gsap.to(proxy, {
          v: target,
          duration: 2,
          ease: 'power4.out',
          onUpdate: function () { el.textContent = proxy.v.toFixed(dec); }
        });
      }
    });
  });

  /* ============================================================
     02 / ASSEMBLY — the signature sequence
     ============================================================ */

  var scene = window.SomaParticles.initAssembly(document.getElementById('assembly-canvas'));
  var phaseEls = document.querySelectorAll('.assembly__phase');
  var lastPhase = -1;

  function setPhase(idx) {
    if (idx === lastPhase) return;
    lastPhase = idx;
    phaseEls.forEach(function (el, i) { el.classList.toggle('is-active', i === idx); });
  }
  setPhase(0);

  ScrollTrigger.create({
    trigger: '#assembly',
    start: 'top top',
    end: '+=350%',
    pin: true,
    anticipatePin: 1,
    onUpdate: function (self) {
      scene.setProgress(self.progress);
      setPhase(scene.phaseAt(self.progress));
    },
    onToggle: function (self) { self.isActive ? scene.start() : scene.stop(); }
  });

  /* ============================================================
     03 / STREAMS — plates
     ============================================================ */

  gsap.utils.toArray('.plate').forEach(function (plate, idx) {
    gsap.from(plate, {
      y: 56,
      opacity: 0,
      duration: 1.1,
      delay: (idx % 2) * 0.12,
      ease: 'power4.out',
      scrollTrigger: { trigger: plate, start: 'top 82%' }
    });

    var paths = plate.querySelectorAll('.draw-path');
    paths.forEach(function (path, pi) {
      var len = path.getTotalLength ? path.getTotalLength() : 0;
      if (!len) return;
      gsap.fromTo(path,
        { strokeDasharray: len, strokeDashoffset: len },
        {
          strokeDashoffset: 0,
          duration: 1.4,
          delay: 0.25 + pi * 0.1,
          ease: 'power2.inOut',
          scrollTrigger: { trigger: plate, start: 'top 75%' }
        });
    });
  });

  var tactile = buildTactileGrid();
  if (tactile) {
    ScrollTrigger.create({
      trigger: '.tactile-grid',
      start: 'top bottom',
      end: 'bottom top',
      onToggle: function (self) { self.isActive ? tactile.start() : tactile.stop(); }
    });
  }

  /* ============================================================
     04 / PIPELINE — horizontal conveyor
     ============================================================ */

  var track = document.getElementById('pipeline-track');
  var dot = document.getElementById('pipeline-dot-dom');
  var stations = document.querySelectorAll('.station');

  function pipelineDistance() {
    return Math.max(track.scrollWidth - window.innerWidth + 120, 0);
  }

  gsap.to(track, {
    x: function () { return -pipelineDistance(); },
    ease: 'none',
    scrollTrigger: {
      trigger: '#pipeline',
      start: 'top top',
      end: function () { return '+=' + (pipelineDistance() + window.innerHeight * 0.5); },
      pin: true,
      scrub: 0.6,
      invalidateOnRefresh: true,
      onUpdate: function (self) {
        if (dot) dot.style.left = (4 + self.progress * 92) + '%';
        stations.forEach(function (st, i) {
          st.classList.toggle('is-lit', self.progress > i * 0.24 + 0.08);
        });
      }
    }
  });

  /* ============================================================
     05 / FIDELITY — the wipe
     ============================================================ */

  buildTraces();

  var wipe = { p: 0 };
  var cleanPane = document.getElementById('fidelity-clean');
  var scanline = document.getElementById('fidelity-scanline');

  gsap.to(wipe, {
    p: 1,
    ease: 'none',
    scrollTrigger: {
      trigger: '.fidelity__pin',
      start: 'top top',
      end: '+=130%',
      pin: true,
      scrub: 0.5
    },
    onUpdate: function () {
      cleanPane.style.clipPath = 'inset(0 ' + ((1 - wipe.p) * 100) + '% 0 0)';
      scanline.style.left = (wipe.p * 100) + '%';
      scanline.style.opacity = wipe.p > 0.985 ? 0 : 1;
    }
  });

  /* ============================================================
     MARQUEE — velocity-reactive
     ============================================================ */

  var marquee = document.getElementById('marquee-track');
  marquee.innerHTML += marquee.innerHTML;
  var mx = 0, skew = 0;
  gsap.ticker.add(function () {
    var half = marquee.scrollWidth / 2;
    if (!half) return;
    var vel = lenis.velocity || 0;
    mx -= 0.6 + Math.min(Math.abs(vel) * 0.06, 4);
    if (mx <= -half) mx += half;
    var targetSkew = Math.max(-8, Math.min(8, vel * 0.35));
    skew += (targetSkew - skew) * 0.08;
    gsap.set(marquee, { x: mx, skewX: skew });
  });

  /* ============================================================
     07 / CTA
     ============================================================ */

  gsap.to('.cta__line > span', {
    y: 0,
    duration: 1.3,
    stagger: 0.14,
    ease: 'power4.out',
    scrollTrigger: { trigger: '.cta', start: 'top 72%' }
  });

  gsap.from('.cta__sub, .cta__actions', {
    opacity: 0,
    y: 24,
    duration: 1.1,
    stagger: 0.12,
    ease: 'power4.out',
    scrollTrigger: { trigger: '.cta', start: 'top 62%' }
  });

  /* ============================================================
     refresh once fonts are in (headline metrics shift pin points)
     ============================================================ */

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () { ScrollTrigger.refresh(); });
  }
})();
