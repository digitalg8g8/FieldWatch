# The relationship orbit

`assets/orbit.js`. Requires `canvas-core.js`.

## What it actually is

A **radial node-link tree** whose angular sectors are partitioned the way a
sunburst partitions them — each node's arc sized by its descendant-leaf count,
children nested inside their parent's arc — but rendered as point marks and
links rather than filled wedges. Because rings are hop distance from the centre,
any single view is an **egocentric n-hop neighbourhood**, and clicking a node
re-roots the layout around it.

Worth knowing the neighbours so you pick the right tool:

| Not this | Why |
|---|---|
| Sunburst / radial treemap | Filled arc wedges, area-encoded. Shares the angular maths, not the marks. |
| Chord diagram | Flows *between* categories around one ring; no hierarchy, no depth axis. |
| Hierarchical edge bundling | A radial tree used as scaffolding for bundled leaf-to-leaf splines — the edges are the point. |
| Force-directed graph | Physics simulation, non-deterministic. This layout is analytic: same input, same picture. |

## The encoding

- **radius** = relationship distance from the centre
- **angle** = lineage — a child always sits inside its parent's arc

Both are structural, which is what makes the picture readable rather than
decorative. Ring colour is deliberately *redundant* with radius, so colour never
carries meaning on its own.

## What it's good and bad at

Good at ownership, lineage, and "what connects to what" — the questions a table
answers only after three sorts and a filter. It puts an entity's whole context
one click away.

Bad at magnitude. You cannot compare quantities arranged around a circle;
angular sector size encodes *descendant count*, not value, and readers will
misread it as value if you let them. Keep quantities in bars beside it.

Also bad as the only view of geography. If records have positions, the map
answers "where" far better; the orbit answers "whose".

## Why three rings

A fourth ring needs a fourth hue. Four-hue sets drawn from a normal categorical
palette almost always fail all-pairs colourblind separation — the marks scatter
around rings, so any two can end up adjacent, which is the strict case. Measured
examples on a dark surface: violet vs blue ΔE 1.9, magenta vs aqua 1.6, yellow
vs orange 4.8, against a floor of 8.

Depth therefore comes from **re-rooting**, not from more rings. That is not a
limitation in practice: three rings plus unlimited drill-down shows more than
five static rings ever could, and stays legible.

Check any set you're tempted by:

```bash
python scripts/validate_palette.py "#3987e5,#d95926,#199e70" \
    --mode dark --surface "#0f1520" --pairs all
```

## buildModel — the one contract that matters

`buildModel(focus)` is called on every rebuild and returns the whole view:

```js
{ center: { label, sub }, ringLabels: ['RING 1','RING 2','RING 3'], tree: [...] }
```

Tree nodes are `{id, label, type, tip, ref, children}`. A node with a `ref`
(`{type, id}`) is focusable and clickable; without one it is a pure grouping
mark. `id` need only be unique among siblings — full keys are composed from the
path, so the same entity can legitimately appear under two parents.

**Return `null` only when the focused record genuinely no longer exists.** A
record that exists but has nothing under it in the current filter should return
a model with an empty `tree`. The orbit then shows an empty state and holds the
user's position and breadcrumb.

Collapsing those two cases into "fall back to root" is the single most damaging
bug you can ship here: applying a filter silently teleports the user somewhere
else, and it reads as the app losing their work even when it was deliberate.

Guard unresolvable ids explicitly, since a lookup miss otherwise throws inside
the draw loop:

```js
if (focus.type === 'region') {
  const g = groups[focus.id];
  if (!g) return null;               // gone -> root, deliberately
  return { center: {...}, ringLabels: [...], tree: buildFrom(g) };  // may be []
}
```

## Re-rooting and the reorientation

`setFocus(ref, label)` records where the chosen node currently sits, starts the
new layout rotated to that angle, and settles it back to zero over ~820ms.
Existing nodes fly from their previous screen positions; new ones grow out of
the centre.

That motion is doing real work — it tells the reader the new view *came from*
the thing they clicked, rather than cutting to an unrelated picture. Without it,
every click feels like a page load.

Positions are interpolated in screen space, not polar, because the global
rotation is animating at the same time; polar interpolation makes nodes take
visibly strange curved detours.

## Labels

Only ring 1 carries standing labels — anything further out is too dense, so
hover supplies the name. Labels are placed radially outward from the centre so
they fan around the circle instead of stacking at similar heights, staggered
outward when neighbours crowd, and drawn with a surface-coloured halo so they
survive over links and gridlines.

Ring 1's own ring label sits *inside* its circle, since its node labels all
extend outward. Placing it at the top like the others guarantees a collision the
moment the inner ring has more than about six nodes.

## Wiring it up

```js
const orbit = CanvasViz.createOrbit(canvas, {
  root: { type: 'root', id: null, label: 'Everything' },
  rings: [122, 226, 322],
  shapeFor: n => n.type === 'site' ? 'square' : null,   // type as form, not colour
  buildModel,
  onFocus: (focus, trail) => renderBreadcrumbs(trail)
});
orbit.attach({ tooltip: CanvasViz.createTooltip(wrap), onSelect: syncRestOfPage });
orbit.rebuild();
```

Call `rebuild()` whenever the underlying data or filters change. Call
`markDirty()` if only the theme changed.

`getTrail()` returns the breadcrumb path; `goTo(i)` jumps to an entry, `back()`
steps up one, and clicking the centre also steps up.

## Zoom and pan

The same problem the map has, for the same reason: once a focus has enough
children to crowd the outer ring, there is no other way to reach the ones that
land off-canvas. Both are opt-in via `attach({ zoomable: true })`:

```js
orbit.attach({ tooltip: tip, zoomable: true, onChange: paintZoomLabel });
document.getElementById('zoomIn').onclick = () =>
  orbit.zoomAbout(canvas.width / 2, canvas.height / 2, 1.25);
```

`zoomAbout(px, py, factor)` follows the map's exact convention — zoom about a
fixed screen point so whatever the reader was looking at stays under the
pointer. `resetZoom()` and `getZoom()` match too. Where it genuinely differs:

- **Range is `0.45`–`4` by default** (`zoomMin`/`zoomMax` options), not the
  map's `1`–`8`. An orbit is often worth *shrinking* to see a wide tree at
  once, which a map never is — the whole world already fits at zoom 1.
- **Marks scale sub-linearly** (`zoom^0.6`, clamped) so a crowded ring at 4x
  doesn't turn its dots into overlapping blobs, and a shrunk tree at 0.45x
  doesn't lose them entirely. Ring *radii* scale fully — the layout genuinely
  spreads out — only the marks themselves scale gently.
- **Pan uses a loose leash, not a coverage clamp.** The map's pan is bounded
  so it can never open a blank edge, because there is a whole world it must
  keep covering. A radial diagram has no such obligation — there is nothing
  wrong with panning it far enough to see blank background around the rings —
  so the orbit just caps how far you can drag (`±75%` of the canvas size,
  scaled by zoom) to stop the diagram getting lost in space, not to guarantee
  full coverage.
- **A zoom or pan drops the re-root transition's position cache.** Node
  screen positions are cached to animate the "fly to the new centre" motion;
  once the view has been zoomed or panned those cached coordinates are stale,
  so both operations clear the cache rather than animate from the wrong place.

Re-rooting works normally while zoomed — clicking a node re-centres the tree
at whatever zoom level you left it, it does not reset to 1.

## Cross-linking

Selection should be shared, not per-widget. When something elsewhere on the page
selects an entity the orbit knows about, re-root the orbit to it; when a node is
clicked, update the rest. Two views that disagree about what is selected are
worse than one view.

Reset the trail to the root before focusing from outside, or you accumulate
nonsense paths like `All > Europe > Alice > Bob`.
