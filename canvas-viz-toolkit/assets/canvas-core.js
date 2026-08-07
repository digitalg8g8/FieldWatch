/* canvas-core.js — shared plumbing for the toolkit's canvas components.
 *
 * No dependencies, no build step. Drop into a <script> tag or inline it.
 * Everything hangs off one global so inlining several files stays tidy.
 *
 * The pieces here are the ones every canvas visual re-invents badly:
 * reading theme colours at draw time, mapping mouse coords onto a canvas that
 * CSS has scaled, nearest-hit picking, an animation loop that idles, and a
 * tooltip that stays on screen.
 */
window.CanvasViz = window.CanvasViz || {};

(function (NS) {
  'use strict';

  /* Read a CSS custom property at draw time rather than caching it.
     Canvas has no cascade: a colour baked in at setup survives a theme flip
     and silently goes wrong. Reading per-draw is what keeps light/dark honest. */
  NS.cssVar = function (name, el) {
    return getComputedStyle(el || document.documentElement).getPropertyValue(name).trim();
  };

  /* Relies on `color-scheme: dark|light` being declared in the theme's tokens,
     which is worth doing anyway — it also themes scrollbars and form controls. */
  NS.isDark = function () {
    return getComputedStyle(document.documentElement).colorScheme.trim().startsWith('dark');
  };

  /* A canvas usually has a fixed backing-store size and a CSS width of 100%,
     so client coords need scaling before they mean anything to your geometry. */
  NS.eventPoint = function (canvas, evt) {
    const b = canvas.getBoundingClientRect();
    return {
      x: (evt.clientX - b.left) * (canvas.width / b.width),
      y: (evt.clientY - b.top) * (canvas.height / b.height),
      rect: b
    };
  };

  /* Nearest hit wins, not first hit. With overlapping marks, first-hit picking
     makes the topmost-drawn item unreachable wherever something overlaps it. */
  NS.pickNearest = function (hits, x, y) {
    let best = null, bd = Infinity;
    for (const h of hits) {
      const d = Math.hypot(h.x - x, h.y - y);
      if (d < h.r && d < bd) { bd = d; best = h; }
    }
    return best;
  };

  /* One RAF loop for any number of layers. A layer that reports isDirty() ===
     false and has no ambient animation costs nothing, which is what makes it
     safe to keep several canvases live on one page. Omit isDirty to redraw
     every frame (correct for anything that animates continuously). */
  NS.createLoop = function (layers) {
    let raf = null, running = false;
    function tick() {
      for (const l of layers) {
        if (!l.isDirty || l.isDirty()) l.draw();
      }
      raf = requestAnimationFrame(tick);
    }
    return {
      start() { if (!running) { running = true; tick(); } },
      stop() { running = false; if (raf) cancelAnimationFrame(raf); raf = null; }
    };
  };

  /* Tooltip anchored inside a positioned container, flipped when it would run
     off an edge. Expects the container to be position:relative. */
  NS.createTooltip = function (container, className) {
    const el = document.createElement('div');
    el.className = className || 'cv-tip';
    el.setAttribute('aria-hidden', 'true');
    Object.assign(el.style, {
      position: 'absolute', pointerEvents: 'none', opacity: '0',
      transition: 'opacity .12s', zIndex: '5'
    });
    container.appendChild(el);
    return {
      el,
      show(evt, html) {
        el.innerHTML = html;
        el.style.opacity = '1';
        const b = container.getBoundingClientRect();
        const w = el.offsetWidth, h = el.offsetHeight;
        let x = evt.clientX - b.left + 14, y = evt.clientY - b.top - h - 8;
        if (x + w > b.width) x = evt.clientX - b.left - w - 14;
        if (y < 0) y = evt.clientY - b.top + 16;
        el.style.left = x + 'px';
        el.style.top = y + 'px';
      },
      hide() { el.style.opacity = '0'; }
    };
  };

  /* Fires for both routes a theme can change by: an explicit data-theme stamp
     (a toggle, or a host page like an artifact viewer) and the OS preference
     when nothing is stamped. Miss the second and canvases go stale on an OS
     switch, because no mutation ever fires. */
  NS.onThemeChange = function (cb) {
    new MutationObserver(cb).observe(document.documentElement, {
      attributes: true, attributeFilter: ['data-theme']
    });
    matchMedia('(prefers-color-scheme: light)').addEventListener('change', function () {
      if (!document.documentElement.getAttribute('data-theme')) cb();
    });
  };

  NS.prefersReducedMotion = function () {
    return matchMedia('(prefers-reduced-motion: reduce)').matches;
  };

  NS.easeInOut = function (x) {
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  };

  /* Draw text with a surface-coloured halo underneath so labels stay readable
     over dense marks and gridlines without needing an opaque box. */
  NS.haloText = function (ctx, text, x, y, fill, halo, width) {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = halo;
    ctx.lineWidth = width || 3.5;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = fill;
    ctx.fillText(text, x, y);
  };

  /* Great-circle path between two points, as [[lat, lon], ...].
     Straight lines between distant cities look wrong on a plate-carree map —
     real routes bow toward the pole. The JS twin of world_geo.gc_points, for
     when routes are derived in the browser rather than baked in.
     The path may cross the antimeridian; geomap.js splits it there. */
  NS.greatCircle = function (lat1, lon1, lat2, lon2, n) {
    n = n || 48;
    const R = Math.PI / 180, D = 180 / Math.PI;
    const p1 = lat1 * R, l1 = lon1 * R, p2 = lat2 * R, l2 = lon2 * R;
    const d = 2 * Math.asin(Math.sqrt(
      Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((l2 - l1) / 2) ** 2));
    if (!d) return [[lat1, lon1], [lat2, lon2]];
    const out = [];
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      const A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
      const x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2);
      const y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2);
      const z = A * Math.sin(p1) + B * Math.sin(p2);
      out.push([Math.atan2(z, Math.hypot(x, y)) * D, Math.atan2(y, x) * D]);
    }
    return out;
  };

  NS.escapeHtml = function (s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
})(window.CanvasViz);
