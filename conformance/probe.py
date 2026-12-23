"""Independent point sampler for paint/0.1. Requires only the Python standard library."""

import argparse
import json
import re
import sys
from fractions import Fraction
from pathlib import Path


VERSION = "paint/0.1"
CLEAR = (0, 0, 0, 0)


def rgb(color):
    if not isinstance(color, str) or not re.fullmatch(r"#[0-9a-fA-F]{6}", color):
        raise ValueError(f"expected #RRGGBB, got {color!r}")
    return tuple(bytes.fromhex(color[1:]))


def integers(obj, *names):
    for name in names:
        if type(obj[name]) is not int:
            raise ValueError(f"{name} must be an integer")


def check_ops(ops):
    """Check supported semantics even for operations outside the sample area."""
    if not isinstance(ops, list):
        raise ValueError("ops must be an array")
    for item in ops:
        op = item["op"]
        if op in ("rect", "clip"):
            integers(item, "x", "y", "width", "height")
            if item["width"] < 0 or item["height"] < 0:
                raise ValueError("negative rectangle size")
        elif op == "circle":
            integers(item, "cx", "cy", "r")
            if item["r"] < 0:
                raise ValueError("negative radius")
        elif op == "layer":
            integers(item, "opacity")
            if not 0 <= item["opacity"] <= 1000:
                raise ValueError("opacity outside 0..1000")
        else:
            raise ValueError(f"unsupported paint operation {op!r}")

        if op in ("layer", "clip"):
            check_ops(item["ops"])
        elif isinstance(item["fill"], str):
            rgb(item["fill"])
        else:
            brush = item["fill"]
            integers(brush, "x1", "x2")
            if brush["kind"] != "linear" or brush["x1"] >= brush["x2"]:
                raise ValueError("expected horizontal linear gradient with x1 < x2")
            rgb(brush["from"])
            rgb(brush["to"])


def inside(box, x, y):
    return (0 <= x - box["x"] < box["width"]
            and 0 <= y - box["y"] < box["height"])


def ink(brush, x):
    if isinstance(brush, str):
        return (*rgb(brush), 1)
    t = Fraction(x - brush["x1"], brush["x2"] - brush["x1"])
    t = max(0, min(1, t))
    channels = zip(rgb(brush["from"]), rgb(brush["to"]))
    return tuple(a + t * (b - a) for a, b in channels) + (1,)


def composite(ops, x, y):
    """Accumulate front to back. RGB is premultiplied in 0..255, alpha in 0..1."""
    result = CLEAR
    for item in reversed(ops):
        op = item["op"]
        if op in ("rect", "clip") and not inside(item, x, y):
            continue
        if op == "circle" and (x - item["cx"])**2 + (y - item["cy"])**2 > item["r"]**2:
            continue
        if op in ("layer", "clip"):
            source = composite(item["ops"], x, y)
            if op == "layer":
                opacity = Fraction(item["opacity"], 1000)
                source = tuple(c * opacity for c in source)
        else:
            source = ink(item["fill"], x)
        remaining = 1 - result[3]
        result = tuple(a + remaining * b for a, b in zip(result, source))
        if result[3] == 1:
            break
    return result


def rgba8(page, x, y):
    if not (0 <= x < page["width"] and 0 <= y < page["height"]):
        return CLEAR
    r, g, b, alpha = composite(page["ops"], x, y)
    if not alpha:
        return CLEAR
    # Convert to straight alpha and round only at the output boundary.
    straight = (Fraction(r, alpha), Fraction(g, alpha), Fraction(b, alpha), alpha * 255)
    return tuple(int(c + Fraction(1, 2)) for c in straight)


def sample(document, points):
    if document["version"] != VERSION or not isinstance(document["pages"], list):
        raise ValueError(f"expected {VERSION} with a pages array")
    pages = []
    for page in document["pages"]:
        integers(page, "width", "height")
        if min(page["width"], page["height"]) <= 0:
            raise ValueError("page dimensions must be positive")
        check_ops(page["ops"])
        pages.append([rgba8(page, x, y) for x, y in points])
    return {"version": VERSION, "format": "rgba8", "points": points, "pages": pages}


def self_test():
    red, blue, green = (255, 0, 0, 255), (0, 0, 255, 255), (0, 255, 0, 255)

    def rect(x, width, fill):
        return dict(op="rect", x=x, y=0, width=width, height=10, fill=fill)

    def verify(name, ops, cases, width=10, height=10):
        page = dict(width=width, height=height, ops=ops)
        points = list(cases)
        actual = sample(dict(version=VERSION, pages=[page]), points)["pages"][0]
        if len(actual) != len(points):
            raise AssertionError(f"{name}: expected {len(points)} points, got {len(actual)}")
        for point, value in zip(points, actual):
            if value != cases[point]:
                raise AssertionError(f"{name} {point}: expected {cases[point]}, got {value}")

    layer = dict(op="layer", opacity=500, ops=[rect(0, 8, "#ff0000"), rect(4, 8, "#0000FF")])
    verify("isolated group", [layer], {(0, 0): (255, 0, 0, 128), (6, 1): (0, 0, 255, 128)})
    verify("source over", [rect(0, 10, "#00ff00"), layer], {(6, 1): (0, 128, 128, 255)})
    verify("nested groups", [dict(op="layer", opacity=500, ops=[layer])],
           {(6, 1): (0, 0, 255, 64)})
    verify("invisible group", [dict(op="layer", opacity=0, ops=[layer])], {(6, 1): CLEAR})

    inner = dict(op="clip", x=4, y=0, width=5, height=8, ops=[rect(0, 10, "#ff0000")])
    outer = dict(op="clip", x=2, y=2, width=4, height=4, ops=[inner])
    verify("clip intersection and scope", [outer, rect(8, 4, "#00ff00")], {
        (3, 2): CLEAR, (4, 2): red, (6, 3): CLEAR, (4, 6): CLEAR,
        (8, 9): green, (10, 1): CLEAR, (9, 10): CLEAR,
    })
    gradient = {"kind": "linear", "x1": 2, "x2": 6, "from": "#0a0000", "to": "#fA00FF"}
    verify("gradient", [rect(0, 10, gradient)], {
        (0, 1): (10, 0, 0, 255), (4, 1): (130, 0, 128, 255), (7, 1): (250, 0, 255, 255),
    })

    # Three one-metre panels, 20 mm gaps. Translate the same artwork into each page.
    for origin, gray, edge_cases in [
        (0, 0, {(979999, 30000): (82, 82, 82, 255), (980000, 30000): blue}),
        (1020000, 86, {(20000, 30000): blue, (20001, 30000): (87, 87, 87, 255)}),
        (2040000, 171, {(999999, 30000): (255, 255, 255, 255)}),
    ]:
        wash = {"kind": "linear", "x1": -origin, "x2": 3040000 - origin,
                "from": "#000000", "to": "#ffffff"}
        background = dict(op="rect", x=0, y=0, width=1000000, height=70000, fill=wash)
        dot = dict(op="circle", cx=1010000 - origin, cy=30000, r=30000, fill="#0000ff")
        verify(f"panel {origin}", [background, dot], {
            (0, 60000): (gray, gray, gray, 255), (1000000, 30000): CLEAR, **edge_cases,
        }, 1000000, 70000)
    print("paint/0.1 self-test passed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("file", nargs="?", help="UTF-8 Paint JSON, or - for stdin")
    parser.add_argument("coords", nargs="*", type=int, help="pairs x y in micrometres")
    args = parser.parse_args()
    if args.self_test:
        if args.file is not None:
            parser.error("--self-test takes no arguments")
        self_test()
        return
    if not args.file or not args.coords or len(args.coords) % 2:
        parser.error("expected file x y [x y ...]")
    points = list(zip(args.coords[::2], args.coords[1::2]))
    try:
        raw = sys.stdin.buffer.read() if args.file == "-" else Path(args.file).read_bytes()
        document = json.loads(raw.decode("utf-8-sig"))
        print(json.dumps(sample(document, points), separators=(",", ":")))
    except (OSError, ValueError, TypeError, KeyError, RecursionError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
