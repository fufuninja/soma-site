# SOMA — Robotics Training Data for Embodied AI

A single-page marketing site. Zero build step — plain HTML/CSS/JS with GSAP
ScrollTrigger + Lenis loaded from CDN.

## Run it

```bash
python3 -m http.server 8741
# open http://localhost:8741/
```

Opening `index.html` directly also works, but a local server is recommended
(fonts + CDN scripts load either way).

## What's in here

| File | Purpose |
|---|---|
| `index.html` | All structure and copy |
| `css/style.css` | Design system — every color/font is a CSS variable in `:root` |
| `js/main.js` | Scroll choreography: Lenis smooth scroll, pinned scenes, counters, marquee, HUD readout |
| `js/hero3d.js` | Three.js hero: ceramic robotic hand that tracks the cursor and fists on scroll |
| `js/assembly.js` | 2D canvas engine: the 4-phase particle assembly (also the hero's WebGL fallback) |
| `screenshots/` | Browser captures from the build/QA pass |

## The scroll journey

1. **Hero** — a five-finger robotic hand tracks your cursor: fingertips hover
   at the pointer, fingers extend to reach, breathe and ripple at rest, snap
   into a grab when you click, and close into a fist as you scroll away. The
   index fingertip feeds the live HUD telemetry label.
2. **Thesis** — manifesto inks in word-by-word; stat counters.
3. **Signal to body** (pinned, ~3.5 viewport-heights) — 1,600 particles morph:
   raw noise → mocap skeleton → trajectory ribbons → robotic gripper that
   closes on an object. Fully scrubbed and reversible.
4. **Sensor streams** — four "plates": teleoperation, mocap, tactile
   (animated taxel field), egocentric video.
5. **The line** (pinned) — horizontal capture→annotate→validate→deliver
   conveyor with progress dot.
6. **Fidelity** (pinned) — scroll-driven wipe comparing commodity 12 Hz data
   against a 500 Hz frame-locked trace.
7. **Scale, marquee** (velocity-reactive), **CTA**, engineering title-block
   footer.

## Customizing

- **Colors:** edit the variables at the top of `css/style.css`
  (`--bone`, `--ceramic`, `--ink`, `--accent`, …). Canvas colors live as
  rgba literals near the top of the matching draw code in `js/assembly.js`.
- **Copy/stats:** everything is in `index.html`; counters read from
  `data-count` / `data-decimals`.
- **Brand:** "SOMA" is a placeholder — search/replace in `index.html`.
- **Fonts:** Fraunces (display) / Schibsted Grotesk (body) / Fragment Mono
  (data labels), loaded from Google Fonts in the `<head>`.

## Accessibility

`prefers-reduced-motion` gets a fully static page (no smooth scroll, no
pinning, final-state visuals, vertical pipeline layout). Focus-visible
outlines and anchor focus handoff are wired for keyboard navigation.
