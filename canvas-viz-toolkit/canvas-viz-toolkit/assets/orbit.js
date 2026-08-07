/* orbit.js — a re-rootable radial node-link tree ("relationship orbit").
 *
 * Requires canvas-core.js.
 *
 * What it is, precisely: a radial node-link tree whose angular sectors are
 * partitioned the way a sunburst partitions them (each node's arc sized by its
 * descendant-leaf count, children nested inside their parent's arc), rendered
 * as point marks and links rather than filled wedges. Rings are hop distance
 * from the centre, so any view is an egocentric n-hop neighbourhood, and
 * clicking a node re-roots the layout around it.
 *
 * The encoding that makes it readable:
 *   radius = relationship distance from the centre
 *   angle  = lineage (a child always sits inside its parent's arc)
 * Both are structural. Ring colour is deliberately redundant with radius, so
 * colour never carries meaning on its own.
 *
 * Three rings is not an arbitrary cap. A fourth ring needs a fourth hue, and
 * four-hue sets generally fail all-pairs CVD separation — check yours with
 * scripts/validate_palette.py --pairs all before assuming otherwise. Depth
 * comes from re-rooting instead of from more rings.
 *
 * Zoom and pan (opt-in — call zoomAbout()/setPan() or wire attach({zoomable:
 * true})) exist for the same reason the map's do: once a focus has enough
 * children to crowd the outer ring, there is no other way to reach them.
 * Panning here uses a loose leash rather than the map's strict "must cover
 * the canvas" clamp — there is no world to keep covered, just a diagram the
 * reader can drag too far and pull back.
 */
(function (NS) {
  'use strict';

  const TAU = Math.PI * 2;
  const TOP = -Math.PI / 2;

  function leaves(n) {
    return n.children && n.children.length
      ? n.children.reduce((s, c) => s + leaves(c), 0) : 1;
  }

  /**
   * createOrbit(canvas, options)
   *
   *   buildModel(focus) -> {center:{label, sub}, ringLabels:[...], tree:[...]}
   *       Called on every rebuild. Return null when `focus` names a record
   *       that no longer exists — the orbit then falls back to the root.
   *       A valid focus with an empty tree is different: that shows an empty
   *       state and stays put. Conflating the two means filtering something
   *       out silently teleports the user to the root and loses their place.
   *
   *   tree node: {id, label, type, tip, ref, children}
   *       `ref` ({type, id}) makes a node focusable and clickable; nodes
   *       without one are pure grouping marks. `id` need only be unique among
   *       siblings — full keys are composed from the path.
   *
   *   shapeFor(node) -> 'hex' | 'square' | 'diamond' | 'dot'
   *       Optional. Lets record type read as form, so type never depends on
   *       colour. Default: hexagons on ring 1, dots further out.
   *
   *   zoomMin/zoomMax  default 0.45 / 4 — the range wheel/keyboard/buttons clamp to.
   */
  NS.createOrbit = function (canvas, options) {
    const opt = Object.assign({
      rings: [122, 226, 322],
      ringTokens: ['--ring-1', '--ring-2', '--ring-3'],
      root: { type: 'root', id: null, label: 'All' },
      tokens: {
        surface: '--surface', ink: '--ink-1', muted: '--ink-3',
        accent: '--accent', graticule: '--graticule'
      },
      duration: 820,
      emptyText: 'No linked records in the current scope',
      zoomMin: 0.45, zoomMax: 4,
      buildModel: null,
      shapeFor: null,
      onFocus: null
    }, options || {});

    const ctx = canvas.getContext('2d');
    const CX = canvas.width / 2, CY = canvas.height / 2;
    const tok = k => NS.cssVar(opt.tokens[k]);
    const ringTok = i => NS.cssVar(opt.ringTokens[Math.min(i, opt.ringTokens.length - 1)]);

    const S = {
      focus: opt.root, trail: [opt.root],
      layout: null, hits: [], hover: null, dirty: true,
      live: new Map(), prev: new Map(),
      t: 1, tStart: 0, rotFrom: 0, rot: 0,
      zoom: 1, panX: 0, panY: 0
    };

    // Everything is drawn about this point rather than the raw canvas centre,
    // so zoom and pan fall out of the existing polar maths untouched.
    const cx = () => CX + S.panX;
    const cy = () => CY + S.panY;
    // Marks scale with zoom but not linearly — at 4x, linear scaling turns
    // dots into blobs that swallow their neighbours; at 0.45x they vanish.
    const markScale = () => Math.max(0.7, Math.min(1.9, Math.pow(S.zoom, 0.6)));

    function clampPan() {
      const lim = Math.max(canvas.width, canvas.height) * 0.75 * S.zoom;
      S.panX = Math.max(-lim, Math.min(lim, S.panX));
      S.panY = Math.max(-lim, Math.min(lim, S.panY));
    }

    /* Zoom about a fixed screen point (the cursor, or the canvas centre for
       buttons/keyboard) so whatever you were looking at stays put. Zooming
       about the origin instead makes the thing under the pointer slide away. */
    function zoomAbout(px, py, factor) {
      const next = Math.max(opt.zoomMin, Math.min(opt.zoomMax, S.zoom * factor));
      if (next === S.zoom) return;
      const wx = (px - cx()) / S.zoom, wy = (py - cy()) / S.zoom;
      S.zoom = next;
      S.panX = px - CX - wx * S.zoom;
      S.panY = py - CY - wy * S.zoom;
      clampPan();
      // Positions are cached in screen space for the re-root transition; a
      // zoom invalidates them, so drop the cache rather than animate from
      // stale coordinates.
      S.prev = new Map();
      S.dirty = true;
    }
    function resetZoom() {
      S.zoom = 1; S.panX = 0; S.panY = 0;
      S.prev = new Map();
      S.dirty = true;
    }
    function setPan(x, y) { S.panX = x; S.panY = y; clampPan(); S.prev = new Map(); S.dirty = true; }

    function allocate(list, a0, a1, ring, parentKey, out) {
      const total = list.reduce((s, n) => s + leaves(n), 0) || 1;
      // A small gap between sibling sectors is what makes the rings read as
      // clustered segments rather than one undifferentiated band of dots.
      const gap = Math.min(0.05, (a1 - a0) * 0.02 / Math.max(1, list.length));
      let a = a0;
      for (const n of list) {
        const w = leaves(n) / total * (a1 - a0);
        const key = parentKey + '/' + n.id;
        out.push({
          key: key, parentKey: parentKey, label: n.label, type: n.type,
          tip: n.tip, ref: n.ref || null, ring: ring, angle: a + w / 2
        });
        if (n.children && n.children.length && ring < opt.rings.length - 1) {
          allocate(n.children, a + gap, a + w - gap, ring + 1, key, out);
        }
        a += w;
      }
    }

    function rebuild() {
      let model = opt.buildModel(S.focus);
      if (!model) {                       // unresolvable record only
        S.focus = opt.root; S.trail = [opt.root];
        model = opt.buildModel(S.focus);
      }
      const nodes = [];
      if (model && model.tree && model.tree.length) {
        allocate(model.tree, TOP, TOP + TAU, 0, '', nodes);
      }
      S.layout = {
        center: (model && model.center) || { label: '', sub: '' },
        ringLabels: (model && model.ringLabels) || [],
        nodes: nodes
      };
      S.dirty = true;
      return S.layout;
    }

    function setFocus(ref, label) {
      // Start the new layout rotated to wherever the chosen node currently
      // sits, then settle it back. That motion is what reads as the map
      // reorienting itself rather than cutting to an unrelated view.
      const was = S.hits.find(h => h.node.ref &&
        h.node.ref.type === ref.type && h.node.ref.id === ref.id);
      S.prev = new Map(S.live);
      let d = was ? (was.node.angle + S.rot) - TOP : 0;
      while (d > Math.PI) d -= TAU;
      while (d < -Math.PI) d += TAU;
      S.rotFrom = d;
      S.t = 0; S.tStart = performance.now();

      S.focus = { type: ref.type, id: ref.id, label: label || String(ref.id) };
      const at = S.trail.findIndex(x => x.type === ref.type && x.id === ref.id);
      S.trail = at >= 0 ? S.trail.slice(0, at + 1) : S.trail.concat([S.focus]);

      rebuild();
      if (opt.onFocus) opt.onFocus(S.focus, S.trail);
    }

    function goToRoot() {
      S.prev = new Map(S.live);
      S.rotFrom = 0; S.t = 0; S.tStart = performance.now();
      S.focus = opt.root; S.trail = [opt.root];
      rebuild();
      if (opt.onFocus) opt.onFocus(S.focus, S.trail);
    }

    function goTo(index) {
      const c = S.trail[index];
      if (!c) return;
      if (c.type === opt.root.type && c.id === opt.root.id) goToRoot();
      else setFocus({ type: c.type, id: c.id }, c.label);
    }

    function back() {
      if (S.trail.length > 1) goTo(S.trail.length - 2);
    }

    function shapeOf(n) {
      if (opt.shapeFor) {
        const s = opt.shapeFor(n);
        if (s) return s;
      }
      return n.ring === 0 ? 'hex' : 'dot';
    }

    function draw() {
      const L = S.layout;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = tok('surface');
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (!L) return;

      if (S.t < 1) S.t = Math.min(1, (performance.now() - S.tStart) / opt.duration);
      const e = NS.easeInOut(S.t);
      S.rot = S.rotFrom * (1 - e);

      const used = new Set(L.nodes.map(n => n.ring));

      // Ring guides and labels. Ring 1's nodes are the only ones carrying
      // standing labels, and those extend outward — so its ring label goes
      // just *inside* its circle, where nothing else is ever drawn.
      ctx.save();
      ctx.font = '600 12px ui-monospace, Consolas, monospace';
      ctx.textAlign = 'center';
      opt.rings.forEach(function (rr0, i) {
        if (!used.has(i)) return;
        const rr = rr0 * S.zoom;
        ctx.strokeStyle = tok('graticule');
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(cx(), cy(), rr, 0, TAU); ctx.stroke();
        const lbl = L.ringLabels[i];
        if (!lbl) return;
        const y = cy() - rr + (i === 0 ? 22 : -11);
        ctx.globalAlpha = 0.9;
        NS.haloText(ctx, lbl.toUpperCase().split('').join(' '), cx(), y, ringTok(i), tok('surface'));
        ctx.globalAlpha = 1;
      });
      ctx.restore();

      // Existing nodes fly from where they were; new ones grow out of the
      // centre. Interpolating in screen space rather than polar keeps the
      // motion sane while the global rotation is also animating.
      const pos = new Map();
      for (const n of L.nodes) {
        const rr = opt.rings[n.ring] * S.zoom, ang = n.angle + S.rot;
        const tx = cx() + Math.cos(ang) * rr, ty = cy() + Math.sin(ang) * rr;
        const p = S.prev.get(n.key);
        const sx = p ? p.x : cx(), sy = p ? p.y : cy();
        pos.set(n.key, { x: sx + (tx - sx) * e, y: sy + (ty - sy) * e });
      }

      // Low-alpha colour reads as haze on paper, so light mode runs thinner.
      const wash = NS.isDark() ? [0.22, 0.13, 0.07] : [0.17, 0.09, 0.04];
      ctx.lineWidth = 1;
      for (const n of L.nodes) {
        const p = pos.get(n.key);
        const q = n.parentKey ? pos.get(n.parentKey) : { x: cx(), y: cy() };
        if (!p || !q) continue;
        const hot = S.hover && (S.hover.key === n.key || S.hover.key === n.parentKey);
        ctx.strokeStyle = ringTok(n.ring);
        ctx.globalAlpha = hot ? 0.55 : wash[Math.min(n.ring, 2)] * e;
        ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // Stagger ring-1 labels outward when neighbours crowd, so a dense inner
      // ring doesn't overprint itself.
      const push = new Map();
      const inner = L.nodes.filter(n => n.ring === 0).sort((a, b) => a.angle - b.angle);
      let lastA = -Infinity, lastP = 0;
      for (const n of inner) {
        const p = (n.angle - lastA) < 0.44 && lastP === 0 ? 16 : 0;
        push.set(n.key, p); lastA = n.angle; lastP = p;
      }

      S.hits = [];
      for (const n of L.nodes) {
        const p = pos.get(n.key);
        const base = (n.ring === 0 ? 9 : n.ring === 1 ? 5.4 : 3.1) * markScale();
        const hot = S.hover && S.hover.key === n.key;
        const r = hot ? base + 2.5 : base;

        ctx.globalAlpha = e;
        ctx.fillStyle = ringTok(n.ring);
        ctx.strokeStyle = tok('surface');
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        const shape = shapeOf(n);
        if (shape === 'square') {
          ctx.rect(p.x - r, p.y - r, r * 2, r * 2);
        } else if (shape === 'diamond') {
          ctx.moveTo(p.x, p.y - r - 1); ctx.lineTo(p.x + r + 1, p.y);
          ctx.lineTo(p.x, p.y + r + 1); ctx.lineTo(p.x - r - 1, p.y); ctx.closePath();
        } else if (shape === 'hex') {
          for (let k = 0; k < 6; k++) {
            const a = k * Math.PI / 3 - Math.PI / 2;
            const x = p.x + Math.cos(a) * (r + 1), y = p.y + Math.sin(a) * (r + 1);
            k ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          }
          ctx.closePath();
        } else {
          ctx.arc(p.x, p.y, r, 0, TAU);
        }
        ctx.fill(); ctx.stroke();
        ctx.globalAlpha = 1;

        if (n.ring === 0 && e > 0.55) {
          const dx = p.x - cx(), dy = p.y - cy(), d = Math.hypot(dx, dy) || 1;
          const ux = dx / d, uy = dy / d;
          const lr = r + 11 + (push.get(n.key) || 0);
          const lx = p.x + ux * lr, ly = p.y + uy * lr;
          ctx.font = '600 10.5px ui-monospace, Consolas, monospace';
          ctx.textAlign = ux < -0.25 ? 'right' : ux > 0.25 ? 'left' : 'center';
          const txt = (n.label.length > 19 ? n.label.slice(0, 18) + '…' : n.label).toUpperCase();
          ctx.globalAlpha = (e - 0.55) / 0.45;
          NS.haloText(ctx, txt, lx, ly + (Math.abs(ux) > 0.25 ? 3.5 : uy < 0 ? -3 : 10),
            tok('ink'), tok('surface'));
          ctx.globalAlpha = 1;
        }

        if (n.ref) S.hits.push({ x: p.x, y: p.y, r: Math.max(7, r + 4), node: n });
        S.live.set(n.key, p);
      }

      // Outer rings are too dense to label standing; hover supplies the name.
      if (S.hover && S.hover.ring > 0) {
        const p = pos.get(S.hover.key);
        if (p) {
          ctx.font = '600 12px ui-monospace, Consolas, monospace';
          ctx.textAlign = p.x < cx() ? 'right' : 'left';
          NS.haloText(ctx, S.hover.label, p.x + (p.x < cx() ? -10 : 10), p.y + 4,
            tok('ink'), tok('surface'), 4);
        }
      }

      // The centre bloom is a dark-mode device; on a light surface a low-alpha
      // warm gradient just turns to mud.
      const dark = NS.isDark();
      const gr = (dark ? 62 : 26) * markScale();
      const g = ctx.createRadialGradient(cx(), cy(), 2, cx(), cy(), gr);
      g.addColorStop(0, tok('accent'));
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save();
      ctx.globalAlpha = dark ? 0.28 : 0.10;
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(cx(), cy(), gr, 0, TAU); ctx.fill();
      ctx.restore();

      ctx.fillStyle = tok('accent');
      ctx.strokeStyle = tok('surface');
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx(), cy(), 13 * markScale(), 0, TAU); ctx.fill(); ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = tok('ink');
      ctx.font = '600 15px ui-monospace, Consolas, monospace';
      const cl = String(L.center.label || '');
      ctx.fillText((cl.length > 28 ? cl.slice(0, 27) + '…' : cl).toUpperCase(), cx(), cy() + 38);
      ctx.fillStyle = tok('muted');
      ctx.font = '11px ui-monospace, Consolas, monospace';
      const cs = String(L.center.sub || '');
      ctx.fillText(cs.length > 44 ? cs.slice(0, 43) + '…' : cs, cx(), cy() + 55);

      if (!L.nodes.length) {
        ctx.font = '12px ui-monospace, Consolas, monospace';
        ctx.fillText(opt.emptyText, cx(), cy() + 84);
      }

      if (S.t >= 1) S.dirty = false;
    }

    function at(evt) {
      const p = NS.eventPoint(canvas, evt);
      const h = NS.pickNearest(S.hits, p.x, p.y);
      return { node: h ? h.node : null, atCentre: Math.hypot(p.x - cx(), p.y - cy()) < 30 * markScale() };
    }

    const api = {
      canvas: canvas, ctx: ctx,
      rebuild: rebuild, draw: draw,
      setFocus: setFocus, goToRoot: goToRoot, goTo: goTo, back: back, at: at,
      getFocus: () => S.focus,
      getTrail: () => S.trail.slice(),
      getLayout: () => S.layout,
      zoomAbout: zoomAbout, resetZoom: resetZoom, setPan: setPan,
      getZoom: () => S.zoom,
      /* The loop uses these to idle. The orbit has no ambient animation, so
         once a transition lands it should cost nothing until something moves. */
      isDirty: () => S.dirty || S.t < 1,
      markDirty: function () { S.dirty = true; },
      setHover: function (node) {
        if (node !== S.hover) { S.hover = node; S.dirty = true; }
        return S.hover;
      },
      /* Wire pointer handling in one call. Pass a tooltip from
         CanvasViz.createTooltip to get hover text for free. Pass
         zoomable:true to also wire wheel-zoom, drag-to-pan and +/-/0 keyboard
         shortcuts — left off by default so a plain orbit doesn't hijack page
         scroll or need a tabindex it doesn't use. */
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
            panFrom = { x: S.panX, y: S.panY };
          });
          addEventListener('mouseup', function () { dragging = false; });
          canvas.addEventListener('wheel', function (evt) {
            evt.preventDefault();
            const p = NS.eventPoint(canvas, evt);
            zoomAbout(p.x, p.y, evt.deltaY < 0 ? 1.12 : 1 / 1.12);
            if (h.onChange) h.onChange();
          }, { passive: false });
          canvas.addEventListener('keydown', function (evt) {
            if (evt.key === '+' || evt.key === '=') { evt.preventDefault(); zoomAbout(CX, CY, 1.25); h.onChange && h.onChange(); }
            else if (evt.key === '-' || evt.key === '_') { evt.preventDefault(); zoomAbout(CX, CY, 1 / 1.25); h.onChange && h.onChange(); }
            else if (evt.key === '0') { evt.preventDefault(); resetZoom(); h.onChange && h.onChange(); }
          });
        }

        canvas.addEventListener('mousemove', function (evt) {
          if (dragging) {
            const p = NS.eventPoint(canvas, evt);
            const dx = p.x - dragFrom.x, dy = p.y - dragFrom.y;
            if (dragMoved || Math.hypot(dx, dy) > DRAG_SLOP) {
              dragMoved = true;
              S.panX = panFrom.x + dx; S.panY = panFrom.y + dy;
              clampPan();
              S.prev = new Map();      // screen-space cache is invalid once panned
              S.dirty = true;
              canvas.style.cursor = 'grabbing';
              if (h.tooltip) h.tooltip.hide();
              return;
            }
          }
          const r = at(evt);
          api.setHover(r.node);
          canvas.style.cursor = (r.node || (r.atCentre && S.trail.length > 1)) ? 'pointer'
            : (h.zoomable ? 'grab' : 'default');
          if (h.tooltip) {
            if (r.node) h.tooltip.show(evt, r.node.tip || NS.escapeHtml(r.node.label));
            else h.tooltip.hide();
          }
          if (h.onHover) h.onHover(r.node);
        });
        canvas.addEventListener('mouseleave', function () {
          api.setHover(null);
          if (h.tooltip) h.tooltip.hide();
        });
        canvas.addEventListener('click', function (evt) {
          if (dragMoved) { dragMoved = false; return; }   // that was a pan, not a pick
          const r = at(evt);
          if (r.node && r.node.ref) {
            setFocus(r.node.ref, r.node.label);
            if (h.onSelect) h.onSelect(r.node);
          } else if (r.atCentre) back();
        });
        return api;
      }
    };
    return api;
  };
})(window.CanvasViz);
