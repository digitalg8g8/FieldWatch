"""Coarse world geometry, with no dependencies and no tile server.

Why this exists: a page under a strict CSP (a published artifact, an offline
report, an air-gapped dashboard) cannot fetch map tiles or pull in Leaflet or
d3-geo. This module produces the geometry locally, so the page only ever needs
plain arrays of numbers.

The map is meant to be drawn as a dot matrix, so coastline precision below
~1.5 degrees would be thrown away anyway. The rings below are deliberately
low-poly, and the resulting stylisation is the point rather than a compromise.
Rings are (lon, lat) in plate-carree. LAND rings are filled; HOLES are
subtracted (inland seas that would otherwise read as land).

    python world_geo.py --step 1.5 --out land.json    # the dot matrix
    python world_geo.py --ascii                       # eyeball check

Run --ascii before shipping. A polygon typo is glaring in the ASCII render and
nearly invisible once the map is drawn as scattered dots.
"""

import argparse
import json
import math

LAND = {
    "north_america": [
        (-168, 66), (-160, 70), (-156, 71), (-145, 70), (-135, 69), (-125, 70),
        (-115, 68), (-105, 68), (-95, 68), (-85, 70), (-80, 73), (-70, 73),
        (-65, 66), (-64, 60), (-78, 62), (-80, 55), (-82, 55), (-79, 51),
        (-79, 46), (-70, 48), (-64, 48), (-60, 47), (-66, 44), (-70, 42),
        (-74, 40), (-76, 37), (-76, 35), (-81, 31), (-80, 25), (-82, 28),
        (-83, 30), (-85, 30), (-89, 29), (-94, 29), (-97, 26), (-97, 21),
        (-95, 19), (-91, 19), (-90, 21), (-87, 21), (-88, 18), (-89, 16),
        (-83, 15), (-84, 11), (-80, 9), (-77, 8), (-79, 9), (-83, 9),
        (-85, 11), (-87, 13), (-92, 16), (-95, 16), (-97, 16), (-102, 18),
        (-106, 21), (-110, 24), (-112, 26), (-114, 30), (-117, 32), (-120, 34),
        (-122, 37), (-124, 41), (-124, 46), (-125, 49), (-130, 54), (-135, 57),
        (-140, 60), (-148, 60), (-153, 57), (-158, 56), (-163, 59), (-166, 62),
    ],
    "greenland": [
        (-45, 60), (-52, 64), (-53, 68), (-58, 70), (-55, 75), (-60, 78),
        (-50, 82), (-30, 83), (-20, 80), (-22, 75), (-30, 70), (-38, 66),
        (-43, 60),
    ],
    "south_america": [
        (-81, -5), (-79, -2), (-80, 1), (-77, 8), (-72, 11), (-64, 10),
        (-61, 10), (-58, 7), (-52, 5), (-50, 0), (-44, -2), (-38, -5),
        (-35, -8), (-38, -13), (-39, -18), (-42, -23), (-48, -25), (-53, -33),
        (-58, -35), (-62, -39), (-63, -42), (-65, -45), (-68, -50), (-69, -53),
        (-74, -53), (-73, -45), (-73, -40), (-72, -35), (-71, -30), (-70, -25),
        (-70, -20), (-71, -16), (-76, -14), (-79, -8),
    ],
    "africa": [
        (-17, 15), (-16, 20), (-13, 25), (-10, 29), (-6, 32), (-2, 35),
        (3, 36), (10, 34), (15, 32), (20, 31), (25, 32), (30, 31), (33, 29),
        (35, 24), (38, 18), (43, 12), (48, 12), (51, 11), (51, 6), (48, 2),
        (43, -1), (41, -5), (40, -10), (35, -15), (35, -20), (32, -26),
        (28, -32), (25, -34), (20, -35), (18, -32), (15, -27), (13, -22),
        (12, -17), (13, -12), (12, -8), (9, -2), (9, 3), (5, 5), (0, 5),
        (-4, 5), (-8, 4), (-13, 8), (-15, 11),
    ],
    "eurasia": [
        (-9, 39), (-9, 43), (-2, 43), (-1, 46), (-4, 48), (-1, 49), (3, 51),
        (5, 53), (7, 54), (8, 57), (6, 58), (5, 62), (11, 64), (14, 67),
        (18, 69), (22, 70), (28, 71), (32, 70), (38, 68), (44, 68), (50, 69),
        (55, 70), (60, 70), (66, 68), (69, 73), (74, 73), (80, 74), (86, 74),
        (92, 76), (100, 77), (106, 77), (112, 76), (114, 73), (120, 73),
        (127, 73), (135, 72), (140, 72), (146, 70), (152, 70), (159, 70),
        (165, 69), (170, 70), (178, 70), (180, 66), (175, 63), (170, 60),
        (163, 58), (160, 54), (156, 51), (155, 57), (150, 59), (143, 59),
        (138, 55), (135, 50), (140, 48), (141, 45), (137, 45), (133, 43),
        (130, 42), (128, 38), (126, 35), (122, 39), (119, 39), (122, 37),
        (121, 32), (122, 30), (120, 25), (117, 23), (113, 22), (110, 21),
        (108, 17), (109, 12), (105, 9), (103, 4), (100, 3), (98, 8), (99, 12),
        (95, 16), (94, 20), (91, 22), (88, 21), (85, 19), (81, 16), (80, 10),
        (77, 8), (75, 12), (73, 17), (70, 20), (68, 23), (66, 25), (62, 25),
        (58, 24), (56, 27), (50, 30), (48, 30), (50, 26), (52, 24), (56, 22),
        (58, 18), (55, 17), (52, 16), (48, 13), (44, 12), (43, 13), (40, 16),
        (38, 20), (35, 24), (34, 28), (34, 31), (36, 36), (30, 41), (28, 41),
        (24, 40), (20, 40), (19, 42), (13, 45), (12, 44), (15, 41), (18, 40),
        (16, 38), (15, 38), (13, 41), (11, 42), (10, 44), (8, 44), (3, 43),
        (0, 40), (-1, 38), (-3, 37), (-6, 36), (-9, 37),
    ],
    "great_britain": [
        (-5, 50), (-3, 51), (1, 51), (2, 53), (-1, 54), (-3, 55), (-2, 57),
        (-4, 58), (-5, 58), (-6, 56), (-5, 54), (-3, 54), (-4, 53), (-5, 51),
    ],
    "ireland": [(-10, 52), (-6, 52), (-6, 55), (-8, 55), (-10, 54)],
    "iceland": [(-24, 64), (-14, 64), (-14, 66), (-22, 66)],
    "japan": [
        (130, 31), (132, 34), (136, 35), (139, 35), (141, 39), (142, 42),
        (145, 44), (143, 45), (141, 41), (138, 37), (135, 34), (131, 33),
    ],
    "sumatra": [(95, 5), (99, 3), (106, -6), (103, -6), (97, 2)],
    "java": [(105, -6), (114, -8), (114, -9), (105, -7)],
    "borneo": [(109, 2), (117, 4), (119, 0), (116, -4), (110, -3)],
    "sulawesi": [(119, 1), (125, 1), (124, -2), (122, -5), (120, -3)],
    "new_guinea": [(131, -1), (141, -3), (150, -9), (147, -10), (138, -8), (131, -2)],
    "philippines": [(120, 14), (124, 18), (126, 14), (126, 7), (122, 6), (120, 10)],
    "taiwan": [(120, 22), (122, 25), (121, 25), (120, 22)],
    "sri_lanka": [(80, 6), (82, 7), (81, 9), (80, 9)],
    "madagascar": [(43, -12), (50, -15), (48, -25), (45, -25), (43, -20)],
    "australia": [
        (113, -22), (114, -26), (116, -32), (119, -34), (126, -32), (131, -31),
        (134, -32), (138, -35), (141, -38), (146, -39), (150, -37), (153, -30),
        (153, -25), (146, -19), (142, -11), (136, -12), (132, -11), (130, -13),
        (126, -14), (122, -17), (114, -22),
    ],
    "tasmania": [(145, -41), (148, -41), (148, -43), (145, -43)],
    "nz_north": [(172, -34), (178, -38), (177, -40), (173, -41), (172, -38)],
    "nz_south": [(166, -46), (171, -41), (174, -41), (170, -46)],
    "cuba": [(-85, 22), (-77, 20), (-74, 20), (-79, 22), (-84, 23)],
}

HOLES = {
    "hudson_bay": [(-95, 58), (-88, 55), (-80, 55), (-78, 60), (-82, 64), (-88, 64), (-94, 62)],
    "black_sea": [(28, 41), (41, 42), (41, 45), (37, 47), (31, 46), (28, 44)],
    "caspian": [(47, 37), (54, 37), (54, 41), (51, 45), (49, 46), (47, 44)],
    "baltic": [(12, 54), (20, 55), (26, 59), (25, 65), (21, 63), (19, 60), (14, 56)],
    "persian_gulf": [(48, 30), (56, 27), (57, 25), (51, 27), (48, 29)],
    "red_sea": [(34, 28), (43, 13), (40, 14), (33, 27)],
}


def _inside(pt, ring):
    """Ray-cast point-in-polygon."""
    x, y = pt
    hit = False
    n = len(ring)
    for i in range(n):
        x1, y1 = ring[i]
        x2, y2 = ring[(i + 1) % n]
        if (y1 > y) != (y2 > y):
            xi = x1 + (y - y1) / (y2 - y1) * (x2 - x1)
            if x < xi:
                hit = not hit
    return hit


def is_land(lon, lat):
    pt = (lon, lat)
    if not any(_inside(pt, r) for r in LAND.values()):
        return False
    return not any(_inside(pt, r) for r in HOLES.values())


def land_dots(step=1.5, lat_min=-56.0, lat_max=79.0):
    """Dot matrix of land cells as a flat [lon, lat, lon, lat, ...] array.

    Flat rather than nested pairs because it halves the JSON size and the
    drawing loop reads it two-at-a-time anyway. At step 1.5 this is ~6.5k
    dots / ~60KB of JSON, which inlines comfortably.
    """
    out = []
    lat = lat_max
    while lat >= lat_min:
        lon = -180.0
        while lon <= 180.0:
            if is_land(lon, lat):
                out.append(round(lon, 1))
                out.append(round(lat, 1))
            lon += step
        lat -= step
    return out


def gc_points(lat1, lon1, lat2, lon2, n=48):
    """Great-circle path between two points, as [[lat, lon], ...].

    Straight lines between cities look wrong on a plate-carree map — real
    routes bow toward the pole. Note the path may cross the antimeridian; the
    renderer has to split it there or you get a line whipping back across the
    whole map (see references/geographic-map.md).
    """
    p1, l1, p2, l2 = map(math.radians, (lat1, lon1, lat2, lon2))
    d = 2 * math.asin(math.sqrt(
        math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin((l2 - l1) / 2) ** 2
    ))
    if d == 0:
        return [[lat1, lon1], [lat2, lon2]]
    pts = []
    for i in range(n + 1):
        f = i / n
        a = math.sin((1 - f) * d) / math.sin(d)
        b = math.sin(f * d) / math.sin(d)
        x = a * math.cos(p1) * math.cos(l1) + b * math.cos(p2) * math.cos(l2)
        y = a * math.cos(p1) * math.sin(l1) + b * math.cos(p2) * math.sin(l2)
        z = a * math.sin(p1) + b * math.sin(p2)
        pts.append([
            round(math.degrees(math.atan2(z, math.sqrt(x * x + y * y))), 2),
            round(math.degrees(math.atan2(y, x)), 2),
        ])
    return pts


def ascii_map(step_lon=2.0, step_lat=3.0, lat_min=-56, lat_max=78):
    """Render the land mask as text so polygon errors are visible."""
    rows = []
    lat = lat_max
    while lat >= lat_min:
        row = "".join("#" if is_land(lon, lat) else "."
                      for lon in _frange(-180, 180, step_lon))
        rows.append(row)
        lat -= step_lat
    return "\n".join(rows)


def _frange(a, b, step):
    x = a
    while x <= b:
        yield x
        x += step


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--step", type=float, default=1.5, help="dot grid spacing in degrees")
    ap.add_argument("--lat-min", type=float, default=-56.0)
    ap.add_argument("--lat-max", type=float, default=79.0)
    ap.add_argument("--out", help="write the dot array to this JSON file")
    ap.add_argument("--ascii", action="store_true", help="print an ASCII land mask and exit")
    a = ap.parse_args()

    if a.ascii:
        print(ascii_map())
        return

    dots = land_dots(a.step, a.lat_min, a.lat_max)
    if a.out:
        with open(a.out, "w", encoding="utf-8") as fh:
            json.dump(dots, fh, separators=(",", ":"))
        print(f"{a.out}: {len(dots) // 2} land dots at step {a.step}")
    else:
        print(json.dumps(dots, separators=(",", ":")))


if __name__ == "__main__":
    main()
