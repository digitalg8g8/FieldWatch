"""Python twin of the dataviz skill's validate_palette.js.

Same thresholds, same Machado-Oliveira-Fernandes (2009) severity-1.0 CVD
transforms, same OKLab dE x100. Ported because this machine has no JS runtime
and the palette checks are meant to be computed, not eyeballed.

    python validate_palette.py "#hex,#hex,..." --mode dark --surface "#0f1520" [--pairs all]
"""

import argparse
import itertools
import math
import re

BAND = {"light": (0.43, 0.77), "dark": (0.48, 0.67)}
CHROMA_FLOOR = 0.10
CVD_TARGET, CVD_FLOOR = 8.0, 6.0
NORMAL_FLOOR = 15.0
CONTRAST_MIN = 3.0
DEFAULT_SURFACE = {"light": "#fcfcfb", "dark": "#1a1a19"}

MACHADO = {
    "protan": [[0.152286, 1.052583, -0.204868],
               [0.114503, 0.786281, 0.099216],
               [-0.003882, -0.048116, 1.051998]],
    "deutan": [[0.367322, 0.860646, -0.227968],
               [0.280085, 0.672501, 0.047413],
               [-0.011820, 0.042940, 0.968881]],
    "tritan": [[1.255528, -0.076749, -0.178779],
               [-0.078411, 0.930809, 0.147602],
               [0.004733, 0.691367, 0.303900]],
}


def hex2srgb(h):
    h = h.strip().lstrip("#")
    return [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]


def s2lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def lin(h):
    return [s2lin(c) for c in hex2srgb(h)]


def rel_lum(h):
    r, g, b = lin(h)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a, b):
    hi, lo = sorted((rel_lum(a), rel_lum(b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)


def oklab_from_lin(rgb):
    r, g, b = rgb
    l = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) ** (1 / 3)
    m = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b) ** (1 / 3)
    s = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b) ** (1 / 3)
    return (
        0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
    )


def oklch(h):
    L, a, b = oklab_from_lin(lin(h))
    return L, math.hypot(a, b)


def simulate(h, kind):
    r, g, b = lin(h)
    M = MACHADO[kind]
    return [max(0.0, min(1.0, M[i][0] * r + M[i][1] * g + M[i][2] * b)) for i in range(3)]


def delta_e(h1, h2, kind=None):
    a = oklab_from_lin(simulate(h1, kind) if kind else lin(h1))
    b = oklab_from_lin(simulate(h2, kind) if kind else lin(h2))
    return 100 * math.dist(a, b)


def validate(palette, mode="light", surface=None, pairs="adjacent"):
    surface = surface or DEFAULT_SURFACE[mode]
    lo, hi = BAND[mode]
    rows, ok = [], True

    offband = [(c, round(oklch(c)[0], 3)) for c in palette if not (lo <= oklch(c)[0] <= hi)]
    ok &= not offband
    rows.append(("Lightness band", "FAIL" if offband else "pass",
                 f"outside band: {offband}" if offband else f"all {len(palette)} inside L {lo}-{hi}"))

    lowc = [(c, round(oklch(c)[1], 3)) for c in palette if oklch(c)[1] < CHROMA_FLOOR]
    ok &= not lowc
    rows.append(("Chroma floor", "FAIL" if lowc else "pass",
                 f"below floor (reads gray): {lowc}" if lowc else f"all {len(palette)} >= {CHROMA_FLOOR}"))

    n = len(palette)
    pairlist = (list(itertools.combinations(range(n), 2)) if pairs == "all"
                else [(i, i + 1) for i in range(n - 1)])
    label = "all-pairs" if pairs == "all" else "adjacent"

    worst = None
    for kind in ("protan", "deutan"):
        for i, j in pairlist:
            d = delta_e(palette[i], palette[j], kind)
            if worst is None or d < worst[0]:
                worst = (d, kind, palette[i], palette[j])
    tri = min((delta_e(palette[i], palette[j], "tritan") for i, j in pairlist), default=99)
    wd = worst[0] if worst else 99
    state = "pass" if wd >= CVD_TARGET else "WARN(floor)" if wd >= CVD_FLOOR else "FAIL"
    ok &= state != "FAIL"
    rows.append(("CVD separation", state,
                 f"worst {label} {worst[3]}<->{worst[2]} dE {wd:.1f} ({worst[1]}) - tritan {tri:.1f}"))

    nworst = min(((delta_e(palette[i], palette[j]), palette[i], palette[j]) for i, j in pairlist),
                 default=(99, "", ""))
    nstate = "pass" if nworst[0] >= NORMAL_FLOOR else "FAIL"
    ok &= nstate == "pass"
    rows.append(("Normal-vision floor", nstate,
                 f"worst {label} {nworst[2]}<->{nworst[1]} dE {nworst[0]:.1f} (normal)"))

    low = [(c, round(contrast(c, surface), 2)) for c in palette if contrast(c, surface) < CONTRAST_MIN]
    rows.append(("Contrast vs surface", "relief" if low else "pass",
                 f"below {CONTRAST_MIN}:1 - relief required: {low}" if low
                 else f"all {len(palette)} >= {CONTRAST_MIN}:1"))
    return rows, ok


ORDINAL_MIN_DL = 0.06      # min OKLCH lightness gap between adjacent steps
ORDINAL_LIGHT_FLOOR = 2.0  # step nearest the surface: WCAG contrast


def _hue(h):
    _, a, b = oklab_from_lin(lin(h))
    return math.degrees(math.atan2(b, a)) % 360


def validate_ordinal(palette, mode="light", surface=None):
    """Ordered categories (stages, tiers, time buckets) take a one-hue ramp.

    The categorical checks FAIL a correct ramp by design — a ramp spans the
    lightness band, and its lightest steps sit under the chroma floor. What
    matters instead is that it reads *as* a ramp: monotone lightness, visible
    gaps between steps, and an end step that still separates from the surface.
    """
    surface = surface or DEFAULT_SURFACE[mode]
    rows, ok = [], True
    Ls = [oklch(c)[0] for c in palette]

    order = sorted(range(len(Ls)), key=lambda i: Ls[i])
    monotone = order == list(range(len(Ls))) or order == list(reversed(range(len(Ls))))
    ok &= monotone
    rows.append(("Monotone lightness", "pass" if monotone else "FAIL",
                 f"L = {[round(x, 3) for x in Ls]}"))

    gaps = [abs(b - a) for a, b in zip(Ls, Ls[1:])]
    tight = [round(g, 3) for g in gaps if g < ORDINAL_MIN_DL]
    ok &= not tight
    rows.append(("Step separation", "FAIL" if tight else "pass",
                 f"gaps below {ORDINAL_MIN_DL}: {tight}" if tight
                 else f"min dL {min(gaps):.3f} >= {ORDINAL_MIN_DL}"))

    near = min(palette, key=lambda c: contrast(c, surface))
    nc = contrast(near, surface)
    ok &= nc >= ORDINAL_LIGHT_FLOOR
    rows.append(("Nearest step vs surface", "pass" if nc >= ORDINAL_LIGHT_FLOOR else "FAIL",
                 f"{near} at {nc:.2f}:1 (floor {ORDINAL_LIGHT_FLOOR})"))
    return rows, ok


def validate_diverging(palette, mode="light", surface=None):
    """Two hue arms around a neutral midpoint (sentiment, variance, delta).

    The midpoint is *supposed* to be a low-chroma grey, so the chroma floor is
    the wrong test. What matters is that adjacent steps stay apart, the arms
    read as genuinely opposite hues, and the midpoint clears the surface.
    """
    surface = surface or DEFAULT_SURFACE[mode]
    rows, ok = [], True
    n = len(palette)
    if n < 3 or n % 2 == 0:
        return [("Shape", "FAIL", f"need an odd count >= 3 (arm, midpoint, arm); got {n}")], False

    worst = min((delta_e(a, b), a, b) for a, b in zip(palette, palette[1:]))
    ok &= worst[0] >= 8.0
    rows.append(("Adjacent separation", "pass" if worst[0] >= 8.0 else "FAIL",
                 f"worst {worst[1]}<->{worst[2]} dE {worst[0]:.1f} (floor 8.0)"))

    mid = palette[n // 2]
    mc = oklch(mid)[1]
    ok &= mc < 0.05
    rows.append(("Neutral midpoint", "pass" if mc < 0.05 else "FAIL",
                 f"{mid} chroma {mc:.3f} (must read as grey: < 0.05)"))

    lo, hi = palette[0], palette[-1]
    gap = abs(_hue(lo) - _hue(hi))
    gap = min(gap, 360 - gap)
    ok &= gap > 90
    rows.append(("Arms oppose", "pass" if gap > 90 else "FAIL",
                 f"{lo} vs {hi}: hue gap {gap:.0f} deg (need > 90, i.e. warm vs cool)"))

    mcon = contrast(mid, surface)
    rows.append(("Midpoint vs surface", "pass" if mcon >= 2.0 else "relief", f"{mid} at {mcon:.2f}:1"))
    return rows, ok


def main():
    ap = argparse.ArgumentParser(
        description="Validate a chart palette. These checks are computable — compute them, don't eyeball them.")
    ap.add_argument("palette", help="comma-separated hex values")
    ap.add_argument("--mode", default="light", choices=["light", "dark"])
    ap.add_argument("--surface", default=None,
                    help="the surface the marks actually sit on; results against the wrong surface are meaningless")
    ap.add_argument("--pairs", default="adjacent", choices=["adjacent", "all"],
                    help="adjacent: bars/lines/stacks. all: scatter, maps, bubble, small multiples")
    ap.add_argument("--kind", default="categorical", choices=["categorical", "ordinal", "diverging"])
    a = ap.parse_args()

    pal = [c.strip() for c in a.palette.split(",") if c.strip()]
    for c in pal:
        if not re.fullmatch(r"#?[0-9a-fA-F]{6}", c):
            print(f"  not a hex colour: {c!r}")
            return 2

    if a.kind == "ordinal":
        rows, ok = validate_ordinal(pal, a.mode, a.surface)
    elif a.kind == "diverging":
        rows, ok = validate_diverging(pal, a.mode, a.surface)
    else:
        rows, ok = validate(pal, a.mode, a.surface, a.pairs)

    surf = a.surface or DEFAULT_SURFACE[a.mode]
    extra = f" pairs={a.pairs}" if a.kind == "categorical" else ""
    print(f"  kind={a.kind} mode={a.mode} surface={surf}{extra} n={len(pal)}")
    for name, state, detail in rows:
        print(f"  {state:<12} {name:<24} {detail}")
    print(f"  => {'OK' if ok else 'HAS FAILURES'}")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
