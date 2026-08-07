# The map/orbit splitter

`assets/splitter.js`. Requires `canvas-core.js`. Not canvas-specific — it just
ships here because a map-plus-orbit cockpit row is exactly what needs it, and
nothing generic already covers a draggable panel divider this small.

## The pattern: one CSS custom property, nothing else

The component never touches your grid definition. It reads and writes a
single CSS custom property on a container you name; your CSS decides what
that property controls:

```css
.row {
  display: grid;
  grid-template-columns: minmax(320px, 1fr) 14px minmax(320px, var(--split-w, 480px));
}
.handle { grid-column: 2; cursor: col-resize; }
```

```js
CanvasViz.createSplitter(document.getElementById('handle'), {
  container: document.querySelector('.row'),
  property: '--split-w',
  default: 480, min: 320, maxMargin: 340,
  invert: true,              // the sized column sits to the RIGHT of the handle
  storageKey: 'myapp-split'  // optional — persists across reloads
});
```

Because the component only ever writes one custom property, it composes with
whatever grid or flex layout you already have. It does not know or care
whether the sized side is a map, an orbit, a sidebar, or something with no
canvas in it at all.

## `invert` is the one option worth getting right

`invert` says which direction growing the *value* corresponds to on screen.
If the sized panel sits to the **right** of the handle, dragging the handle
**left** should grow it — but "left" is a *decreasing* clientX, so without
`invert: true` the value would shrink exactly when the reader is visibly
asking for more room. Get this backwards and the drag direction feels
inverted from the very first interaction; there is no subtle version of this
bug. If the sized panel is on the **left** of the handle instead, leave
`invert` at its default `false`.

## `min` and `maxMargin`, not `min` and `max`

The ceiling is expressed as *how much to reserve for the other side*
(`maxMargin`), not as an absolute maximum, because the container can resize
(a browser window, a splitter nested in another layout) and a fixed max
wouldn't track that. The effective ceiling is recomputed on every drag as
`container width − maxMargin`, so the flexible side can never be squeezed to
zero regardless of how the container itself changes size.

## Keyboard and persistence

The handle is a `role="separator"` with arrow-key support (`step`, default
20px) — set once and left on the element unless you've already given it a
different `role`/`aria-orientation` yourself, in which case those are
respected. Pass `storageKey` for `localStorage` persistence; without it the
split resets to `default` on every reload, which is the right choice for a
demo or a page where the split reflects something session-specific (like the
orbit's current focus) rather than a durable preference.

## What it does not do

It does not enforce a minimum on *both* sides by default — only the sized
side has a `min`; the flexible side's floor comes entirely from your grid's
own `minmax(...)`, same as the container's. It does not touch the drag
target's `cursor` CSS (`col-resize` is a one-line rule you already wrote for
the handle). And it does not animate — a splitter that eases into position
after you let go reads as laggy, not polished; direct 1:1 tracking is correct
here even though the map and orbit components both use easing for their own
transitions.
