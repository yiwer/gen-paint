"""Cross-check SDK glyph runs against native HarfBuzz on the same font bytes.

Run python -B conformance/verify-shaping.py with uharfbuzz installed, or use
uv run --with uharfbuzz==0.57.0 python -B conformance/verify-shaping.py.
The reference independently checks positions, clusters and glyph IDs. Both
engines use HarfBuzz. These samples do not certify general bidi or line breaking.
"""

from hashlib import sha256
import json
from pathlib import Path
import subprocess

try:
    import uharfbuzz as hb
except ModuleNotFoundError:
    raise SystemExit(
        "Requires uharfbuzz. Run uv run --with uharfbuzz==0.57.0 "
        "python -B conformance/verify-shaping.py"
    ) from None


ROOT = Path(__file__).resolve().parents[1]
SAMPLES = [
    ("han", "zh", "ttb", "「山海之间」"),
    ("han", "zh", "ltr", "山海之间，潮汐交叠。"),
    ("latin", "en", "ltr", "AV office fi ffi e\u0301 s\u0327"),
    ("arabic", "ar", "rtl", "مَرْحَبًا بِالعَالَمِ"),
]
FRAME = [1000, 1000, 290000, 30000]
BASELINE = 16000
RUN_SDK = """
import {readFileSync} from 'node:fs'
import {preparePublication} from 'gen-paint/publish'
const cases = JSON.parse(readFileSync(0, 'utf8'))
const lines = cases.map(({file, source}) =>
  preparePublication(source, {face: readFileSync(file)}).compose({}).trace[0].lines)
process.stdout.write(JSON.stringify(lines))
"""


def fixture(name, language, direction, text, size):
    file = f"examples/assets/fonts/{name}.ttf"
    raw = (ROOT / file).read_bytes()
    body = {
        "id": "story", "kind": "story", "frames": [FRAME], "baseline": BASELINE,
        "lineHeight": 26000, "direction": direction, "align": "start",
        "spans": [{"text": text, "language": language, "size": size,
                   "fonts": ["face"], "fill": "#122233"}],
    }
    if direction == "ttb":
        body.update(writingMode="vertical-rl", direction="auto", frames=[[1000, 1000, 26000, 90000]])
    source = {
        "version": "design/0.2", "expression": "cel-core/0.1",
        "schema": {"version": "types/0.1", "root": {"record": {}}},
        "resources": {"face": {"kind": "font", "mediaType": "font/ttf",
                               "uri": "local.ttf", "sha256": sha256(raw).hexdigest()}},
        "outputs": [{"id": "page", "width": 300000, "height": 100000,
                     "layout": {"kind": "single"}, "body": body}],
    }
    return {"source": source, "file": file}, native(raw, language, direction, text, size)


def native(raw, language, direction, text, size):
    face = hb.Face(raw)
    font = hb.Font(face)
    font.scale = (face.upem, face.upem)
    buf = hb.Buffer()
    buf.add_codepoints(list(map(ord, text)))
    buf.direction = direction
    buf.language = language
    buf.guess_segment_properties()
    hb.shape(font, buf)

    # Native clusters index Unicode scalars. SDK ranges are half-open UTF-16.
    indices = [0]
    for char in text:
        indices.append(indices[-1] + (2 if ord(char) > 0xFFFF else 1))
    infos = buf.glyph_infos
    starts = sorted({g.cluster for g in infos})
    ends = dict(zip(starts, starts[1:] + [len(text)]))

    def um(units):
        # Match Math.round at positive and negative ties, using exact integers.
        return (2 * units * size + face.upem) // (2 * face.upem)

    vertical = direction == "ttb"
    advance = um(sum(-p.y_advance if vertical else p.x_advance for p in buf.glyph_positions))
    left, top, width, _ = FRAME
    origin = left if direction == "ltr" else left + width - advance
    if vertical:
        origin = 1000 + 26000 - BASELINE
    glyphs = []
    pen = 0
    for info, pos in zip(infos, buf.glyph_positions):
        if not info.codepoint or (pos.x_advance if vertical else pos.y_advance):
            raise ValueError("Fixture contains an unavailable glyph or a cross-axis advance")
        movement = -pos.y_advance if vertical else pos.x_advance
        x = origin + um(pos.x_offset if vertical else pen + pos.x_offset)
        y = top + um(pen - pos.y_offset) if vertical else top + BASELINE - um(pos.y_offset)
        glyphs.append({
            "id": info.codepoint,
            "start": indices[info.cluster], "end": indices[ends[info.cluster]],
            "advance": um(pen + movement) - um(pen),
            "x": x, "y": y,
        })
        pen += movement
    return {
        "font": "face", "level": int(direction == "rtl"), "start": 0, "end": indices[-1],
        "x": origin, "y": top if vertical else top + BASELINE, "advance": advance, "glyphs": glyphs,
    }


def compare(path, expected, actual):
    if isinstance(expected, dict) and isinstance(actual, dict):
        for key, value in expected.items():
            compare(f"{path}.{key}", value, actual.get(key))
    elif isinstance(expected, list) and isinstance(actual, list):
        compare(path + ".length", len(expected), len(actual))
        for i, (a, b) in enumerate(zip(expected, actual)):
            compare(f"{path}[{i}]", a, b)
    elif expected != actual or type(expected) is not type(actual):
        raise ValueError(f"{path}: expected {expected!r}, received {actual!r}")


def main():
    print(f"Reference: uharfbuzz {hb.__version__}, HarfBuzz {hb.version_string()}")
    fixtures, checks = [], {}
    for name, lang, direction, text in SAMPLES:
        # The second size exercises cumulative rounding at fractional advances.
        for size in (9000, 8625):
            data, run = fixture(name, lang, direction, text, size)
            fixtures.append(data)
            checks[f"{name}/{direction}/{size}"] = run
    result = subprocess.run(
        ["node", "--input-type=module", "-e", RUN_SDK], input=json.dumps(fixtures),
        cwd=ROOT, stdout=subprocess.PIPE, encoding="utf-8", check=True,
    )
    lines = json.loads(result.stdout)
    compare("cases", len(checks), len(lines))
    for (title, run), actual in zip(checks.items(), lines):
        compare(title, [{"runs": [run]}], actual)
        print(f"PASS {title}  {len(run['glyphs'])} glyphs, advance {run['advance']} um")


if __name__ == "__main__":
    main()
