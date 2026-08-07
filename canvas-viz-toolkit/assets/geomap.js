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
      tokens: {
        surface: '--surface', land: '--land', graticule: '--graticule',
        axis: '--line', accent: '--accent'
      }
    }, options || {});

    const ctx = canvas.getContext('2d');
    const t0 = performance.now();
    let hits = [];

    const projX = lon => (lon + 180) / 360 * canvas.width;
    const projY = lat => (opt.latMax - lat) / (opt.latMax - opt.latMin) * canvas.height;
    const invX = x => x / canvas.width * 360 - 180;
    const invY = y => opt.latMax - y / canvas.height * (opt.latMax - opt.latMin);
    const tok = k => NS.cssVar(opt.tokens[k]);

    function drawArc(path, splitAt) {
      // A great circle can cross the antimeridian. Drawn naively the line
      // whips back across the entire map, which looks like a bug because it is.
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

    return {
      canvas: canvas, ctx: ctx, glyphs: GLYPHS,
      project: (lat, lon) => ({ x: projX(lon), y: projY(lat) }),
      unproject: (x, y) => ({ lat: invY(y), lon: invX(x) }),
      draw: draw,
      /* Returns the point under the cursor, or null. */
      pick: function (evt) {
        const p = NS.eventPoint(canvas, evt);
        const h = NS.pickNearest(hits, p.x, p.y);
        return h ? h.data : null;
      }
    };
  };
})(window.CanvasViz);
