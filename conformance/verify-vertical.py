"""Verify mixed vertical text via native HarfBuzz, including every transformed contour point.

uv run --offline --with uharfbuzz==0.57.0 python -B conformance/verify-vertical.py

The reference uses the same font bytes and HarfBuzz family as the SDK. It checks the
declared orientations, known two-column break and geometry, not general Unicode conformance.
"""
from fractions import Fraction
from hashlib import sha256
import json
from math import floor
from pathlib import Path
import subprocess

import uharfbuzz as hb


ROOT = Path(__file__).resolve().parents[1]
FILES = {name: f"examples/assets/fonts/{name}.ttf" for name in ("han", "latin")}
RAW = {name: (ROOT / filename).read_bytes() for name, filename in FILES.items()}
FONTS = {name: hb.Font(hb.Face(raw)) for name, raw in RAW.items()}
# One paragraph. The first column fits 9.774 em but not the following 汐.
# The 2 glyph appears at three different horizontal scales in a single document.
COLUMNS = (
    (("「山海」", "upright"), ("AVoffice", "sideways"), ("潮", "upright"), ("26", "combine")),
    (("汐", "upright"), ("2026", "combine"), ("之间。", "upright"),
     ("AV", "sideways"), ("风", "upright"), ("2", "combine"), ("。", "upright")),
)
RUN_SDK = """
import { readFileSync } from 'node:fs'
import { preparePublication } from 'gen-paint/publish'
const jobs = JSON.parse(readFileSync(0, 'utf8'))
process.stdout.write(JSON.stringify(jobs.map(doc => {
  const files = Object.fromEntries(Object.entries(doc.resources).map(([id,r])=>[id,readFileSync(r.uri)]))
  return preparePublication(doc, files).compose({})
})))
"""


def document(size):
    spans = []
    for column in COLUMNS:
        for text, orientation in column:
            upright = orientation == "upright"
            span = dict(text=text, size=size, fill="#123456", language="zh" if upright else "en",
                        fonts=["han"] if upright else ["latin"])
            if not upright:
                span["orientation"] = orientation
            spans.append(span)
    body = dict(kind="story", id="column", writingMode="vertical-rl", direction="auto", align="start",
                lineHeight=22000, baseline=10500, frames=[[3000, 5000, 44000, size*10]], spans=spans)
    return dict(version="design/0.3", expression="cel-core/0.1",
                schema=dict(version="types/0.1", root={"record": {}}),
                resources={name: dict(kind="font", mediaType="font/ttf", uri=FILES[name],
                                      sha256=sha256(raw).hexdigest()) for name, raw in RAW.items()},
                outputs=[dict(id="page", width=50000, height=110000, layout=dict(kind="single"), body=body)])


def expect(label, actual, target):
    if actual != target:
        raise ValueError(f"{label}: got {actual!r}, expected {target!r}")


class Outline:
    """Collect native quadratic/cubic pen commands directly in page axes."""
    def __init__(self, transform):
        self.transform = transform
        self.commands = []

    def draw(self, op, *points):
        self.commands.append([op, *(v for point in points for v in self.transform(*point))])

    def moveTo(self, point):
        self.draw("M", point)

    def lineTo(self, point):
        self.draw("L", point)

    def qCurveTo(self, *points):
        self.draw("Q", *points)

    def curveTo(self, *points):
        self.draw("C", *points)

    def closePath(self):
        self.draw("Z")


def native(text, orientation, size, offset, x, y):
    upright = orientation == "upright"
    font = FONTS["han" if upright else "latin"]
    upem = font.face.upem
    buf = hb.Buffer()
    buf.add_codepoints(list(map(ord, text)))
    buf.direction = "ttb" if upright else "ltr"
    buf.language = "zh" if upright else "en"
    buf.script = "Hani" if upright else "Latn"
    hb.shape(font, buf)
    total = sum(p.x_advance for p in buf.glyph_positions)
    scale_x = max(total, upem) if orientation == "combine" else upem

    def um(n, units=upem):
        # Exact for fractional TrueType control points and negative half-way values.
        return floor(Fraction(n) * size / units + Fraction(1, 2))

    def contour(u, v):
        if orientation == "sideways":
            return um(v), um(u)
        return um(u, scale_x), um(-v)

    horizontal = font.get_font_extents("ltr")
    center = um(horizontal.ascender + horizontal.descender, 2 * upem)
    half = (size + 1) // 2
    pen = 0
    starts = sorted({g.cluster for g in buf.glyph_infos})
    ends = dict(zip(starts, starts[1:] + [len(text)]))
    # Every scalar in this fixture is in the BMP, so UTF-16 offsets coincide.
    for i, (info, pos) in enumerate(zip(buf.glyph_infos, buf.glyph_positions, strict=True)):
        if not info.codepoint:
            raise ValueError("Missing native glyph for " + text)
        before = um(pen)
        if upright:
            gx, gy = x + um(pos.x_offset), y + um(pen - pos.y_offset)
            pen -= pos.y_advance
        elif orientation == "sideways":
            gx, gy = x - center + um(pos.y_offset), y + um(pen + pos.x_offset)
            pen += pos.x_advance
        else:
            left = x - half + (size - um(total, scale_x)) // 2
            gx = left + um(pen + pos.x_offset, scale_x)
            gy = y + half + center - um(pos.y_offset)
            pen += pos.x_advance
        advance = (size if i == 0 else 0) if orientation == "combine" else um(pen) - before
        outline = Outline(contour)
        font.draw_glyph_with_pen(info.codepoint, outline)
        yield dict(id=info.codepoint, x=gx, y=gy, advance=advance, start=offset+info.cluster,
                   end=offset+ends[info.cluster]), outline.commands


def verify(size, result):
    paint = result["paint"]
    ops = paint["pages"][0]["ops"]
    story, = result["trace"]
    offset = span = count = commands = 0
    expect("column count", len(story["lines"]), 2)
    for number, (column, line) in enumerate(zip(COLUMNS, story["lines"], strict=True)):
        x, y = 47000 - number * 22000 - 10500, 5000
        expect("baseline", line["baseline"], x)
        expect("interval", line["interval"], [x-11500, y, 22000, size*10])
        expect("direction", line["direction"], "ttb")
        expect("column start", line["start"], offset)
        expect("whole spans", len(line["runs"]), len(column))
        for (text, orientation), run in zip(column, line["runs"], strict=True):
            label = f"{size}/{text}"
            expect(label + " origin", (run["x"],run["y"]), (x,y))
            expect(label + " orientation", run.get("orientation", "upright"), orientation)
            expect(label + " range", (run["span"], run["start"], run["end"]), (span, offset, offset+len(text)))
            glyphs = list(native(text, orientation, size, offset, x, y))
            expect(label + " length", len(run["glyphs"]), len(glyphs))
            advance = 0
            for (expected, contour), glyph in zip(glyphs, run["glyphs"], strict=True):
                for key, value in expected.items():
                    expect(f"{label} glyph {count} {key}", glyph[key], value)
                expect(label + " op", glyph["op"], count)
                op = ops[count]
                expect(label + " paint", (op["op"], op["x"], op["y"]), ("outline", expected["x"], expected["y"]))
                actual = paint["outlines"][op["ref"]]
                expect(label + " contour length", len(actual), len(contour))
                for a, b in zip(actual, contour, strict=True):
                    expect(f"{label} glyph {count} command {commands}", a, b)
                    commands += 1
                advance += expected["advance"]
                count += 1
            expect(label + " advance", run["advance"], advance)
            y += advance
            offset += len(text)
            span += 1
        expect("column end", (line["end"], line["consumedTo"], line["advance"]), (offset, offset, y-5000))
    expect("all glyphs painted", len(ops), count)
    print(f"PASS  vertical-rl {size} um: 2 columns, {span} runs, {count} glyphs, {commands} outline commands")


if __name__ == "__main__":
    sizes = (9000, 8625)
    print(f"Native reference: uharfbuzz {hb.__version__}, HarfBuzz {hb.version_string()}")
    jobs = [document(size) for size in sizes]
    result = subprocess.run(["node", "--input-type=module", "-e", RUN_SDK], cwd=ROOT,
                            input=json.dumps(jobs), stdout=subprocess.PIPE, encoding="utf-8", check=True)
    for size, output in zip(sizes, json.loads(result.stdout), strict=True):
        verify(size, output)
