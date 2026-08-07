# Field Watch — a full example built with this toolkit

A situational-awareness console for a global sales force, built entirely from
the components in this repo: `geomap.js` (zoomable/pannable world map with
sortie trails), `orbit.js` (a zoomable/pannable relationship orbit), and
`splitter.js` (the draggable divider between them) — plus a coverage heatmap,
an activity histogram, and a searchable meeting-intelligence reader that
aren't part of the generic toolkit, because they're specific to this dataset.

**All data is synthetic** — 74 reps, 205 accounts, 780 meeting reports,
generated deterministically from a seed. No real people, companies, or
records.

## Two files, two different jobs

| File | What it's for |
|---|---|
| `dashboard.html` | **Open this one.** Self-contained, ~2.9MB, the data is inlined. Double-click it or serve it — no build step, no server required. |
| `dashboard_template.html` | **Read this one, don't open it.** The un-inlined source, with a `/*__FLEET_DATA__*/` placeholder where the dataset gets injected at build time. Opening it directly in a browser gives a blank page — `DATA` is undefined. It exists so you can see how a real app wires all three components together: cross-linked selection between the map and the orbit, the splitter, both zoom/pan implementations in the same page, a click-to-filter heatmap, and a scoped activity histogram. |

## What's worth reading in the template

- The map and orbit share selection two ways — hovering a rep marker lights
  the matching orbit node and vice versa, and the orbit's current focus
  (a region, an industry, a single rep) dims out-of-scope map markers rather
  than hiding them, so you can see what a selection excluded.
- The coverage heatmap's own cell counts deliberately ignore the two filters
  it controls (industry, stage) — otherwise selecting one cell would collapse
  every other cell to zero and make the heatmap unusable for switching
  between cells without deselecting first. Search `heatmapAccounts` for the
  comment explaining why.
- The activity histogram at the bottom of the map panel fills space that
  would otherwise sit empty (the map's height is driven by its width; the
  orbit next to it is a fixed square) — a case study in "the panel is wider
  than it is tall, put something there" rather than a design accident.

## Regenerating this example

The dataset generator, the geometry, and the build script for this specific
example live in a separate project and aren't included here — this folder is
a snapshot for reading and reference, not a build pipeline. `scripts/world_geo.py`
and `scripts/validate_palette.py` one level up are the toolkit's own generic
versions; the sales-specific dataset generator that produced this particular
`dashboard.html` is not part of the toolkit.
