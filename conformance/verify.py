"""Check interchange artifacts from any writer. Browser and schema checks are optional."""
import argparse
from collections import defaultdict
import json
from pathlib import Path
import xml.etree.ElementTree as ET

from probe import rgba8, check_ops


ROOT = Path(__file__).resolve().parents[1]


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def require(result, explanation):
    if not result:
        raise ValueError(explanation)


def schemas():
    from jsonschema import Draft202012Validator
    validators = []
    for name in ("design", "paint"):
        schema = read(ROOT / "spec" / (name + ".schema.json"))
        Draft202012Validator.check_schema(schema)
        validators.append(Draft202012Validator(schema))
    return validators


def inspect(folder, validators):
    vectors = read(ROOT / "conformance/points.json")
    for name, points in vectors.items():
        design = read(ROOT / "examples" / (name + ".design.json"))
        result = read(folder / (name + ".paint.json"))
        if validators:
            validators[0].validate(design)
            validators[1].validate(result)
        pages = result["pages"]
        require(result["version"] == "paint/0.1", name)
        require(len(pages) == {"book": 29, "mural": 3, "tickets": 2}[name], name + " pagination")
        by_page = defaultdict(list)
        for index, x, y, expected in points:
            by_page[index].append((x, y, expected))
        for index, page in enumerate(pages):
            check_ops(page["ops"])
            key = f"{name}.{index+1}"
            svg = (folder / (key + ".svg")).read_text(encoding="utf-8")
            root = ET.fromstring(svg)
            w, h = page["width"], page["height"]
            require(root.attrib["viewBox"].split() == ["0", "0", str(w), str(h)], key + " viewBox")
            for dimension in ("width", "height"):
                v = root.attrib[dimension]
                require(v.endswith("mm") and float(v[:-2]) == page[dimension]/1000, key + " " + dimension)
            for x, y, target in by_page[index]:
                actual = list(rgba8(page, x, y))
                require(actual == target, (key, x, y, actual, target))
            if by_page[index]:
                yield key, svg, w, h, by_page[index]
        print(f"PASS  {name} {len(pages)} pages, {len(points)} point checks")


# Rasterize SVG in isolation. Only use the local fixtures emitted by a trusted test run.
DRAW = """
async ([svg,w,h,points]) => {
  const image = new Image()
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  await image.decode()
  const canvas = new OffscreenCanvas(1600, Math.round(1600*h/w))
  const ctx = canvas.getContext('2d', {willReadFrequently:true})
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  return points.map(([x,y]) => Array.from(ctx.getImageData(
    Math.floor(x*canvas.width/w), Math.floor(y*canvas.height/h), 1, 1).data))
}
"""


def check_chrome(samples):
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=True)
        try:
            tab = browser.new_page()
            peak = 0
            for key, svg, w, h, points in samples:
                actual = tab.evaluate(DRAW, [svg, w, h, points])
                for (x, y, expected), pixel in zip(points, actual, strict=True):
                    err = max(abs(a-b) for a, b in zip(expected, pixel))
                    require(err <= 3, (key, x, y, expected, pixel))
                    peak = max(peak, err)
            print("PASS  Chrome", browser.version, "maximum absolute channel error", peak)
        finally:
            browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("--schemas", action="store_true")
    parser.add_argument("--chrome", action="store_true")
    options = parser.parse_args()
    sampled = list(inspect(options.folder, schemas() if options.schemas else None))
    if options.chrome:
        check_chrome(sampled)
