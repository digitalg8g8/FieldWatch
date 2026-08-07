# Colour, computed

`scripts/validate_palette.py`. No dependencies — standard library only.

The point of this script: whether a palette works for colourblind readers is
**measurable**, not a matter of taste. Reasoning about it produces confident
wrong answers. Run the numbers.

```bash
python scripts/validate_palette.py "#2a78d6,#eb6834,#1baf7a" \
    --mode dark --surface "#0f1520" --pairs all
```

Exit code 0 means every hard gate passed; 1 means something failed.

## Always pass the real surface

`--surface` must be the colour the marks actually sit on. A palette validated
against white and then drawn on a dark panel has been validated against nothing.
This is the most common way to get a clean report and a broken chart.

Run both themes separately. Dark mode is not an inversion — it needs its own
steps, validated against its own surface.

## --pairs is the decision that matters most

Pick it by what the reader's eye actually has to compare.

- **`adjacent`** — bars, lines, stacked segments, anything with a fixed order.
  Only neighbouring series ever touch, so only neighbouring pairs are checked.
- **`all`** — **maps, scatter, bubble, small multiples, radial layouts.** Marks
  scatter, so any two colours can end up side by side. Every pair is checked.

`all` is dramatically stricter. A palette that comfortably carries eight series
in a bar chart typically supports **three** on a map. Past three, fold the rest
into "Other", facet into small multiples, or move the distinction into mark
*shape* and keep colour for a coarser state.

Using `adjacent` for a scatter plot is the quiet failure mode here: the report
comes back clean and the chart is still unreadable.

## What each check means

| Check | Why it exists |
|---|---|
| Lightness band | Colours outside the band vanish into the surface or glare against it. Light and dark have different bands. |
| Chroma floor | Below it a hue reads as grey and stops being an identity. |
| CVD separation | Distance under simulated protanopia and deuteranopia (Machado-Oliveira-Fernandes, severity 1.0). Target ΔE ≥ 8; 6–8 is a floor that is only legal with a second encoding channel. |
| Normal-vision floor | Full-colour readers must also tell neighbours apart. A hard gate at ΔE 15 — a second encoding channel does *not* excuse failing this. |
| Contrast vs surface | Below 3:1 is a documented relief case, not an automatic failure: ship visible direct labels or a table view alongside. |

ΔE here is Euclidean distance in OKLab ×100.

## Ordinal and diverging scales

The categorical checks fail a *correct* ramp by design — a ramp deliberately
spans the lightness band, and its lightest steps sit under the chroma floor. Use
the right mode instead.

```bash
# one hue, light -> dark: stages, tiers, time buckets
python scripts/validate_palette.py "#6da7ec,#2a78d6,#184f95" \
    --kind ordinal --mode light --surface "#f5f4ef"

# two arms around a neutral midpoint: sentiment, variance, delta
python scripts/validate_palette.py "#184f95,#3987e5,#a3a199,#e07158,#a82824" \
    --kind diverging --mode light --surface "#f5f4ef"
```

**Ordinal** checks monotone lightness, a visible gap between steps (ΔL ≥ 0.06),
and that the step nearest the surface still clears 2:1.

**Diverging** checks adjacent separation, that the midpoint really is a neutral
grey (chroma < 0.05 — a coloured midpoint destroys the "nothing happening here"
reading), that the two arms are genuinely opposite hues (> 90° apart, so warm vs
cool), and that the midpoint clears the surface.

On a dark surface a diverging scale inverts: the extremes should be the
*brightest* steps and the midpoint the dimmest, since intensity has to increase
outward and brightness is what carries intensity against dark.

## When something fails

Re-step the colour and re-run. Do not ship a failing pair and hope, and do not
add a legend and call it mitigated — a legend does not help if two marks are
indistinguishable.

Practical moves, in order of preference:

1. **Re-step** — nudge lightness or chroma until it clears. Usually enough.
2. **Reorder** — for adjacent-pairs checks, the slot *ordering* is the safety
   mechanism. Reordering the same hues can fix a failure with zero colour changes.
3. **Reduce series** — fold the tail into "Other", or facet.
4. **Move the distinction to shape/texture** and demote colour to a coarser state.

## Reference values

If you modify the script, this must still hold — it proves the port matches the
reference implementation:

```bash
python scripts/validate_palette.py \
  "#2a78d6,#eb6834,#1baf7a,#eda100,#e87ba4,#008300,#4a3aa7,#e34948" --mode light
# worst adjacent CVD ΔE 9.1 (protan), normal-vision floor 19.6
```

A validated starting set, if you have no brand colours to work from:

| Slot | Light | Dark |
|---|---|---|
| 1 blue | `#2a78d6` | `#3987e5` |
| 2 orange | `#eb6834` | `#d95926` |
| 3 aqua | `#1baf7a` | `#199e70` |
| 4 yellow | `#eda100` | `#c98500` |
| 5 magenta | `#e87ba4` | `#d55181` |
| 6 green | `#008300` | `#008300` |
| 7 violet | `#4a3aa7` | `#9085e9` |
| 8 red | `#e34948` | `#e66767` |

The **first three validate all-pairs in both modes** — those are the ones to use
on maps and in radial layouts. All eight validate adjacent-pairs for bars and
lines. Status colours (`good #0ca30c`, `warning #fab219`, `serious #ec835a`,
`critical #d03b3b`) are reserved and should never be reused as a series colour;
pair them with an icon and a label so they never depend on hue alone.
