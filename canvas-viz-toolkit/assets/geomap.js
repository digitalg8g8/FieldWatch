/* geomap.js — a world map on canvas with no tile server and no map library.
 *
 * Requires canvas-core.js. Geometry comes from scripts/world_geo.py, which
 * emits a flat [lon, lat, lon, lat, ...] array of land cells.
 *
 * Projection is plate-carree (linear lon->x, lat->y). It is the right choice
 * here precisely because it is simple: no distortion maths, trivially
 * invertible for hit-testing, and it keeps the dot matrix on a regular grid.
 * Set the canvas backing size to match the clipped lat range or the world
 * comes out stretched — see aspectFor() below.
 *
 * Zoom and pan are opt-in (pass zoomable:true to attach()). A map with no
 * ambient animation and no zoom just draws once; a map with pulsing points
 * should sit in a continuously-redrawing loop layer regardless (see
 * canvas-core.js createLoop) rather than trying to dirty-flag its way out of
 * it, since whether a given draw() call needs a pulse frame depends on the
 * caller's data, not on anything this component tracks itself.
 */
(function (NS) {
  'use strict';

  const GLYPHS = ['circle', 'ring', 'triangle', 'square', 'diamond'];

  /* Height that keeps degrees square for a given width and lat clip.
     Miss this and everyone reads the map as subtly wrong without knowing why. */
  NS.aspectFor = function (width, latMax, latMin) {
    return Math.round(width * ((latMax - latMin) / 360));
  };

  /**
   * createGeoMap(canvas, options)
   *
   *   land        flat [lon,lat,...] from world_geo.py
   *   latMax/Min  clip range; default 80 / -58 drops Antarctica and empty Arctic
   *   tokens      CSS custom property names read fresh on every draw
   *   graticule   degree spacing for the grid, or 0 for none
   *   zoomMin/zoomMax  default 1 / 8 — you cannot zoom out past the whole
   *       world, since it already fits; only in
   *
   * draw(state) takes:
   *   points  [{lat, lon, color, glyph, size, pulse, selected, id, ...}]
   *   arcs    [{path:[[lat,lon],...], color, alpha, width, dash}]
   *
   * Points and arcs are passed per-draw rather than held, so the caller keeps
   * one source of truth and the map never holds a stale copy of the data.
   */
  NS.createGeoMap = function (canvas, options) {
    const opt = Object.assign({
      land: [],
      latMax: 80, latMin: -58,
      graticule: 30,
      dotScale: 520,
      zoomMin: 1, zoomMax: 8,
      tokens: {
        surface: '--surface', land: '--land', graticule: '--graticule',
        axis: '--line', accent: '--accent'
      }
    }, options || {});

    const ctx = canvas.getContext('2d');
    const t0 = performance.now();
    let hits = [];

    const Z = { zoom: 1, panX: 0, panY: 0 };
    const baseX = lon => (lon + 180) / 360 * canvas.width;
    const baseY = lat => (opt.latMax - lat) / (opt.latMax - opt.latMin) * canvas.height;
    const projX = lon => baseX(lon) * Z.zoom + Z.panX;
    const projY = lat => baseY(lat) * Z.zoom + Z.panY;
    const invX = x => ((x - Z.panX) / Z.zoom) / canvas.width * 360 - 180;
    const invY = y => opt.latMax - ((y - Z.panY) / Z.zoom) / canvas.height * (opt.latMax - opt.latMin);
    const tok = k => NS.cssVar(opt.tokens[k]);

    /* Clamp so the zoomed map always fully covers the canvas — panning
       reveals a different part of the world but never opens a blank edge. */
    function clampPan() {
      Z.panX = Math.min(0, Math.max(canvas.width * (1 - Z.zoom), Z.panX));
      Z.panY = Math.min(0, Math.max(canvas.height * (1 - Z.zoom), Z.panY));
    }
    /* Zoom about a fixed screen point (the cursor, or the canvas centre for
       buttons/keyboard) so whatever you were looking at stays put. */
    function zoomAbout(px, py, factor) {
      const next = Math.max(opt.zoomMin, Math.min(opt.zoomMax, Z.zoom * factor));
      if (next === Z.zoom) return;
      const bx = (px - Z.panX) / Z.zoom, by = (py - Z.panY) / Z.zoom;
      Z.zoom = next;
      Z.panX = px - bx * Z.zoom;
      Z.panY = py - by * Z.zoom;
      clampPan();
    }
    function resetZoom() { Z.zoom = 1; Z.panX = 0; Z.panY = 0; }

    function drawArc(path, splitAt) {
      // A great circle can cross the antimeridian. Drawn naively the line
      // whips back across the entire map, which looks like a bug because it is.
      // The split threshold is the unzoomed canvas width on purpose: zoom
      // scales a real antimeridian jump and an ordinary sample-to-sample
      // step by the same factor, so their ratio — and this threshold's
      // correctness — holds at any zoom level.
      ctx.beginPath();
      let prev = null;
      for (const p of path) {
        const x = projX(p[1]), y = projY(p[0]);
        if (prev !== null && Math.abs(x - prev) > splitAt) {
          ctx.stroke(); ctx.beginPath(); ctx.moveTo(x, y);
        } else if (prev === null) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        prev = x;
      }
      ctx.stroke();
    }

    function glyphPath(g, x, y, r) {
      ctx.beginPath();
      if (g === 'triangle') {
        ctx.moveTo(x + r + 1, y); ctx.lineTo(x - r, y - r + 0.5); ctx.lineTo(x - r, y + r - 0.5); ctx.closePath();
      } else if (g === 'diamond') {
        ctx.moveTo(x, y - r - 1); ctx.lineTo(x + r + 1, y); ctx.lineTo(x, y + r + 1); ctx.lineTo(x - r - 1, y); ctx.closePath();
      } else if (g === 'square') {
        ctx.rect(x - r + 0.6, y - r + 0.6, (r - 0.6) * 2, (r - 0.6) * 2);
      } else {
        ctx.arc(x, y, r, 0, Math.PI * 2);   // circle and ring share the path
      }
    }

    function draw(state) {
      const W = canvas.width, H = canvas.height;
      const s = state || {};
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = tok('surface');
      ctx.fillRect(0, 0, W, H);

      if (opt.graticule > 0) {
        ctx.strokeStyle = tok('graticule');
        ctx.lineWidth = 1;
        for (let lon = -180; lon <= 180; lon += opt.graticule) {
          ctx.beginPath(); ctx.moveTo(projX(lon), 0); ctx.lineTo(projX(lon), H); ctx.stroke();
        }
        for (let lat = -60; lat <= 80; lat += opt.graticule / 1.5) {
          ctx.beginPath(); ctx.moveTo(0, projY(lat)); ctx.lineTo(W, projY(lat)); ctx.stroke();
        }
        ctx.strokeStyle = tok('axis');
        ctx.beginPath(); ctx.moveTo(0, projY(0)); ctx.lineTo(W, projY(0)); ctx.stroke();
      }

      // Land is the base layer everything else is read against. If it is too
      // faint the map reads as noise; too strong and the data disappears.
      const land = opt.land;
      const dot = Math.max(2.2, W / opt.dotScale);
      ctx.fillStyle = tok('land');
      for (let i = 0; i < land.length; i += 2) {
        const y = projY(land[i + 1]);
        if (y < -4 || y > H + 4) continue;
        ctx.fillRect(projX(land[i]) - dot / 2, y - dot / 2, dot, dot);
      }

      const phase = NS.prefersReducedMotion() ? 0.5
        : (Math.sin((performance.now() - t0) / 900) + 1) / 2;

      for (const a of (s.arcs || [])) {
        ctx.strokeStyle = a.color || tok('accent');
        ctx.globalAlpha = a.alpha == null ? 0.3 : a.alpha;
        ctx.lineWidth = a.width || 1;
        ctx.setLineDash(a.dash || []);
        drawArc(a.path, W * 0.5);
      }
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;

      hits = [];
      // Pulsing marks last so their rings sit above their quiet neighbours.
      const pts = (s.points || []).slice().sort((a, b) => (a.pulse ? 1 : 0) - (b.pulse ? 1 : 0));
      for (const p of pts) {
        const x = projX(p.lon), y = projY(p.lat);
        const r = p.size || (p.selected ? 8 : 5.6);
        const col = p.color || tok('accent');

        if (p.pulse) {
          ctx.strokeStyle = col;
          ctx.globalAlpha = (1 - phase) * 0.55;
          ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(x, y, r + 3 + phase * 9, 0, Math.PI * 2); ctx.stroke();
          ctx.globalAlpha = 1;
        }

        const g = p.glyph || 'circle';
        ctx.lineWidth = 2;
        if (g === 'ring') {
          ctx.strokeStyle = col;
          ctx.lineWidth = 2.2;
          glyphPath(g, x, y, r - 0.6);
          ctx.stroke();
        } else {
          ctx.fillStyle = col;
          ctx.strokeStyle = tok('surface');
          glyphPath(g, x, y, r);
          ctx.stroke();
          ctx.fill();
        }

        if (p.selected) {
          ctx.strokeStyle = tok('accent');
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(x, y, r + 6, 0, Math.PI * 2); ctx.stroke();
        }
        hits.push({ x: x, y: y, r: Math.max(9, r + 5), data: p });
      }
      ctx.globalAlpha = 1;
    }

    function pick(evt) {
      const p = NS.eventPoint(canvas, evt);
      const h = NS.pickNearest(hits, p.x, p.y);
      return h ? h.data : null;
    }

    const api = {
      canvas: canvas, ctx: ctx, glyphs: GLYPHS,
      project: (lat, lon) => ({ x: projX(lon), y: projY(lat) }),
      unproject: (x, y) => ({ lat: invY(y), lon: invX(x) }),
      draw: draw,
      /* Returns the point under the cursor, or null. Low-level primitive —
         attach() below builds hover/click/zoom/pan on top of it, but pick()
         stays available for callers who want to wire their own. */
      pick: pick,
      zoomAbout: zoomAbout, resetZoom: resetZoom,
      getZoom: () => Z.zoom,
      /* Wire pointer handling in one call. Pass a tooltip from
         CanvasViz.createTooltip for hover text. Pass zoomable:true to also
         get wheel-zoom, drag-to-pan and +/-/0 keyboard shortcuts — off by
         default so a static map doesn't hijack page scroll or grab a
         tabindex it has no use for. */
      attach: function (handlers) {
        const h = handlers || {};
        const DRAG_SLOP = 4;
        let dragging = false, dragMoved = false, dragFrom = null, panFrom = null;

        if (h.zoomable) {
          canvas.setAttribute('tabindex', '0');
          canvas.addEventListener('mousedown', function (evt) {
            if (evt.button !== 0) return;
            dragging = true; dragMoved = false;
            dragFrom = NS.eventPoint(canvas, evt);
            panFrom = { x: Z.panX, y: Z.panY };
          });
          addEventListener('mouseup', function () { dragging = false; });
          canvas.addEventListener('wheel', function (evt) {
            evt.preventDefault();
            const p = NS.eventPoint(canvas, evt);
            zoomAbout(p.x, p.y, evt.deltaY < 0 ? 1.15 : 1 / 1.15);
            if (h.onChange) h.onChange();
          }, { passive: false });
          canvas.addEventListener('keydown', function (evt) {
            const cx = canvas.width / 2, cy = canvas.height / 2;
            if (evt.key === '+' || evt.key === '=') { evt.preventDefault(); zoomAbout(cx, cy, 1.25); h.onChange && h.onChange(); }
            else if (evt.key === '-' || evt.key === '_') { evt.preventDefault(); zoomAbout(cx, cy, 1 / 1.25); h.onChange && h.onChange(); }
            else if (evt.key === '0') { evt.preventDefault(); resetZoom(); h.onChange && h.onChange(); }
          });
        }

        canvas.addEventListener('mousemove', function (evt) {
          if (dragging) {
            const p = NS.eventPoint(canvas, evt);
            const dx = p.x - dragFrom.x, dy = p.y - dragFrom.y;
            if (dragMoved || Math.hypot(dx, dy) > DRAG_SLOP) {
              dragMoved = true;
              Z.panX = panFrom.x + dx; Z.panY = panFrom.y + dy;
              clampPan();
              canvas.style.cursor = 'grabbing';
              if (h.tooltip) h.tooltip.hide();
              if (h.onChange) h.onChange();
              return;
            }
          }
          const p = pick(evt);
          canvas.style.cursor = p ? 'pointer' : (h.zoomable ? 'grab' : 'crosshair');
          if (h.tooltip) {
            if (p) h.tooltip.show(evt, p.tip || NS.escapeHtml(p.label || ''));
            else h.tooltip.hide();
          }
          if (h.onHover) h.onHover(p);
        });
        canvas.addEventListener('mouseleave', function () {
          if (h.tooltip) h.tooltip.hide();
          if (h.onHover) h.onHover(null);
        });
        canvas.addEventListener('click', function (evt) {
          if (dragMoved) { dragMoved = false; return; }   // that was a pan, not a pick
          const p = pick(evt);
          if (h.onSelect) h.onSelect(p);
        });
        return api;
      }
    };
    return api;
  };
})(window.CanvasViz);
