"""Independent checks for the trusted folio fixture, its resolved Paint and exported SVG."""
import argparse
import base64
from hashlib import sha256
import json
from pathlib import Path
import xml.etree.ElementTree as ET


ROOT = Path(__file__).resolve().parents[1]
SVG = "{http://www.w3.org/2000/svg}"


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def require(condition, message):
    if not condition:
        raise ValueError(message)


def schemas(design, paint):
    from jsonschema import Draft202012Validator
    for name, doc in (("design", design), ("paint", paint)):
        schema = read(ROOT / "spec" / f"{name}-0.2.schema.json")
        Draft202012Validator.check_schema(schema)
        Draft202012Validator(schema).validate(doc)
    print("PASS  design/0.2 and paint/0.2 JSON schemas")


def resources(design, paint, issue):
    manifest = design["resources"]
    require(set(paint["assets"]) == {issue["photo"]}, "one shared photograph")
    for name, filename in (("coast", "coast.jpg"), ("han", "fonts/han.ttf"),
                           ("arabic", "fonts/arabic.ttf"), ("latin", "fonts/latin.ttf")):
        data = (ROOT / "examples/assets" / filename).read_bytes()
        digest = sha256(data).hexdigest()
        require(manifest[name]["sha256"] == digest, f"{name} digest")
        if name == issue["photo"]:
            require(paint["assets"][name] == {
                "width": 960, "height": 1280, "mediaType": "image/jpeg", "sha256": digest,
                "base64": base64.b64encode(data).decode("ascii"),
            }, "JPEG identity, dimensions and no URI")
    refs = {op["ref"] for page in paint["pages"] for op in page["ops"] if op["op"] == "outline"}
    require(refs == set(paint["outlines"]) and refs, "closed outline table")
    for ref, commands in paint["outlines"].items():
        require(commands and commands[0][0] == "M" and commands[-1] == ["Z"], ref)
        for cmd in commands:
            require(len(cmd) == {"M": 3, "L": 3, "Q": 5, "C": 7, "Z": 1}.get(cmd[0])
                    and all(type(x) is int for x in cmd[1:]), ref)


def partition(intervals, start, end, label):
    """Order by source position, independent of bidi traversal and visual placement."""
    for left, right in sorted(intervals):
        require(start == left < right <= end, (label, start, left, right, end))
        start = right
    require(start == end, (label, start, end))


def story(node, entry, ops, issue, outlines):
    name = node["id"]
    text, spans = "", []
    for span in node["spans"]:
        value = span["text"]
        if isinstance(value, dict):
            value = issue[value["cel"].split(".")[-1]]
        spans.append([len(text), len(text) + len(value)])
        text += value
    # This fixture contains only BMP scalars. Python positions therefore equal UTF-16 offsets.
    require(len(text.encode("utf-16-le")) == 2 * len(text) and spans == entry["spanRanges"], name)
    cursor, indexes, evidence = 0, [], set()
    for line in entry["lines"]:
        a, b, c = line["start"], line["end"], line["consumedTo"]
        require(a == cursor < b <= c <= len(text) and text[b:c] in ("", " ", "\n")
                and "\n" not in text[a:b], (name, "source", cursor, a, b, c))
        cursor = c
        frame = line["frame"]
        fx, fy, fw, fh = node["frames"][frame]
        x, y, w, h = line["interval"]
        vertical = node.get("writingMode") == "vertical-rl"
        cross, thickness, length = (x, w, h) if vertical else (y, h, w)
        require(fx <= x < x+w <= fx+fw and fy <= y < y+h <= fy+fh
                and (line["direction"] == "ttb") == vertical and thickness == node["lineHeight"]
                and line["baseline"] == cross + node["baseline"]
                and line["advance"] <= line["used"] <= length, (name, "line box", a))
        runs = line["runs"]
        partition([(r["start"], r["end"]) for r in runs], a, b, name)
        require(sum(run["advance"] for run in runs) == line["advance"], (name, "line advance"))
        for run in runs:
            i = run["span"]
            style = node["spans"][i]
            require(spans[i][0] <= run["start"] < run["end"] <= spans[i][1]
                    and run["font"] in style["fonts"], (name, "span/font"))
            glyphs = run["glyphs"]
            if vertical:
                require(run["x"] == line["baseline"] and run["y"] == y and len(glyphs) == 6
                        and all(a["x"] == b["x"] and a["y"] < b["y"] for a,b in zip(glyphs,glyphs[1:])),
                        "top-to-bottom Han column")
            # Multiple glyphs can share a cluster, e.g. Arabic vowels and their base.
            clusters = [(g["start"], g["end"]) for g in glyphs]
            partition(set(clusters), run["start"], run["end"], (name, "clusters"))
            require(clusters == sorted(clusters, reverse=bool(run["level"] % 2)), (name, "bidi"))
            require(sum(g["advance"] for g in glyphs) == run["advance"], (name, "run advance"))
            for glyph in glyphs:
                source = text[glyph["start"]:glyph["end"]]
                index = glyph["op"]
                require(glyph["id"] > 0 and (index is None) == source.isspace(), (name, "glyph", source))
                if index is None:
                    continue
                indexes.append(index)
                op = ops[index]
                require((op["op"], op["x"], op["y"], op["fill"]) ==
                        ("outline", glyph["x"], glyph["y"], style["fill"]), (name, "ink", index))
                require(all(x <= glyph["x"]+dx <= x+w and y <= glyph["y"]+dy <= y+h
                            for cmd in outlines[op["ref"]] for dx,dy in zip(cmd[1::2],cmd[2::2])),
                        (name, "outline outside line", index))
                evidence.add(run["font"])
                if source == "ffi":
                    evidence.add("ligature")
                if run["font"] == "arabic" and glyph["advance"] == 0 and glyph["y"] != line["baseline"]:
                    evidence.add("mark")
    require(cursor == len(text), (name, "lost trailing text"))
    area = entry["paintRange"]
    require(indexes == list(range(area["from"] + len(node.get("figures", [])), area["to"])), (name, "op coverage"))
    if name == "essay":
        require({"han", "arabic", "latin", "ligature", "mark"} <= evidence, evidence)
        # Photo ends at y=181 mm; its 6 mm gutter blocks the first four bands on the right.
        bands = [(l["frame"], l["interval"]) for l in entry["lines"]]
        expected = [(0, [12000, 159000+i*7100, 67000 if i < 4 else 89000, 7100]) for i in range(13)]
        expected += [(1, [109000, 159000+i*7100, 89000, 7100]) for i in range(4, 11)]
        require(bands == expected, "essay wrap and continuation")
    if name == "callArabic":
        line = entry["lines"][0]
        require(line["direction"] == "rtl" and [r["level"] for r in line["runs"]] == [2, 1]
                and line["runs"][0]["start"] == text.index("2026"), "RTL headline with LTR digits")


def shift(commands, x, y=0):
    return [[cmd[0], *(n + (y if i % 2 else x) for i, n in enumerate(cmd[1:]))] for cmd in commands]


def window(op, dx):
    if op["op"] == "path":
        return dict(op, commands=shift(op["commands"], dx))
    result = dict(op, x=op["x"] + dx)
    if "ops" in op:
        result["ops"] = [window(child, dx) for child in op["ops"]]
    return result


def check_trace(design, issue, pages, trace, outlines):
    by_name = {item["node"]: item for item in trace}
    require(len(trace) == len(by_name), "unique occurrences")
    visited, lines, glyphs = set(), 0, 0
    for output, page in zip(design["outputs"], pages[:2], strict=True):
        ops = page["ops"]
        cursor = 0
        for node in [output["background"], output["body"], *output["body"]["children"]]:
            name = node["id"]
            visited.add(name)
            entry = by_name[name]
            require(entry["output"] == output["id"] and entry["visible"] and
                    entry["page"] == (0 if output["id"] == "journal" else None), (name, "origin"))
            area = entry["paintRange"]
            require(not area["groups"] and cursor == area["from"] < area["to"] <= len(ops), (name, "paint range"))
            if node["kind"] == "group":
                require(area["to"] == len(ops), name)
                continue
            op = ops[cursor]
            if node["kind"] != "story":
                require(area["to"] == cursor + 1, (name, "single op"))
            if node["kind"] == "story":
                story(node, entry, ops, issue, outlines)
                lines += len(entry["lines"])
                glyphs += sum(len(r["glyphs"]) for l in entry["lines"] for r in l["runs"])
                if name == "essay":
                    visited.add("plate")
                    plate = by_name["plate"]
                    require(plate["imageBox"] == [84000,26000,114000,155000]
                            and plate["paintRange"] == {"groups":[], "from":cursor, "to":cursor+1}, "figure range")
            elif node["kind"] == "path":
                require(op["commands"] == shift(node["commands"], node["x"], node["y"])
                        and op["fillRule"] == node["fillRule"] and op.get("stroke") == node.get("stroke")
                        and op["fill"] == (issue["accent"] if name == "sun" else "none"), name)
            elif node["kind"] == "rect":
                require(op == dict(op="rect", **{k: node[k] for k in ("x","y","width","height","fill")}), name)
            if name in ("essay", "ocean"):
                box = [84000,26000,114000,155000] if name == "essay" else [186000,0,134000,125000]
                crop = [82875,26000,116250,155000] if name == "essay" else [186000,-26834,134000,178667]
                fields = ("x","y","width","height")
                require(op == {"op":"clip", **dict(zip(fields,box)), "ops":[
                    {"op":"image", "asset":issue["photo"], **dict(zip(fields,crop))}
                ]}, (name, "cover crop"))
            cursor = area["to"]
        require(cursor == len(ops), "complete output")
    require(set(by_name) == visited, "trace nodes")
    require(pages[2]["ops"] == [window(op, -162000) for op in pages[1]["ops"]], "4 mm seam")
    return lines, glyphs


def path_d(commands):
    return [str(token) for command in commands for token in command]


def inspect_svg(path, page, paint):
    svg = path.read_text(encoding="utf-8")
    require("<?" not in svg and "<!" not in svg, "unexpected SVG instructions")
    root = ET.fromstring(svg)
    w, h = page["width"], page["height"]
    require(root.attrib["viewBox"] == f"0 0 {w} {h}", path.name + " viewBox")
    for k in ("width", "height"):
        size = root.attrib[k]
        require(size.endswith("mm") and float(size[:-2]) == page[k] / 1000, path.name + " " + k)
    ids = {}
    for el in root.iter():
        require(el.tag in {SVG + k for k in ("svg", "defs", "image", "clipPath", "rect", "use", "path", "g")},
                "unexpected SVG element, text or external font")
        for key, value in el.attrib.items():
            require(not key.startswith(("font", "on", "style", "{")) and
                    ("url(" not in value or key == "clip-path" and value.startswith("url(#"))
                    and (key != "href" or el.tag in (SVG+"use", SVG+"image")), "external SVG reference")
        if "id" in el.attrib:
            require(el.attrib["id"] not in ids, "duplicate SVG id")
            ids[el.attrib["id"]] = el
    images = list(root.iter(SVG+"image"))
    require(len(images) == 1 and images[0].get("href") ==
            "data:image/jpeg;base64," + paint["assets"]["coast"]["base64"], "embedded image")
    for el in root.iter(SVG+"use"):
        require(el.get("href", "").startswith("#") and el.get("href")[1:] in ids, "unbound use")
    # The reference SVG profile emits one drawable per top-level operation in this fixture.
    draws = [el for el in root if el.tag != SVG+"defs"]
    for op, el in zip(page["ops"], draws, strict=True):
        kind = op["op"]
        if kind == "outline":
            shape = ids[el.attrib["href"][1:]]
            require(el.tag == SVG+"use" and shape.tag == SVG+"path"
                    and shape.attrib["d"].split() == path_d(paint["outlines"][op["ref"]])
                    and all(el.attrib[k] == str(op[k]) for k in ("x", "y", "fill")), "SVG outline")
        elif kind == "path":
            require(el.tag == SVG+"path" and el.attrib["d"].split() == path_d(op["commands"])
                    and el.attrib["fill-rule"] == op["fillRule"] and el.attrib["fill"] == op["fill"], "SVG path")
        elif kind == "clip":
            mask = ids[el.attrib["clip-path"][5:-1]]
            im = op["ops"][0]
            transform = f"translate({im['x']} {im['y']}) scale({im['width']} {im['height']})"
            require(mask.tag == SVG+"clipPath" and all(mask[0].get(k) == str(op[k]) for k in ("x","y","width","height"))
                    and el[0].get("href") == "#"+images[0].get("id") and el[0].get("transform") == transform, "SVG crop")
        else:
            require(kind == "rect" and el.tag == SVG+"rect", "SVG operation")
    return svg, w, h


# Coordinates in mm. Each page is rasterized at exactly 8 pixels/mm. Count full-ink
# interiors in text zones and coarse RGB bins in the photo; avoid edge color goldens.
DRAW = """
async ([svg,w,h,points,zones]) => {
  const image = new Image()
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  await image.decode()
  const canvas = new OffscreenCanvas(8*w/1000,8*h/1000)
  const ctx = canvas.getContext('2d',{willReadFrequently:true})
  ctx.drawImage(image,0,0,canvas.width,canvas.height)
  const pixels = points.map(([x,y])=>Array.from(ctx.getImageData(Math.floor(8*x),Math.floor(8*y),1,1).data))
  const counts = zones.map(([x,y,w,h,ink])=>{
    const data = ctx.getImageData(8*x,8*y,8*w,8*h).data
    const colors = new Set()
    let n = 0
    for (let i=0; i<data.length; i+=4) {
      if (data[i+3] < 252) continue
      if (!ink) colors.add((data[i]>>4)*256+(data[i+1]>>4)*16+(data[i+2]>>4))
      else if (ink.every((v,j)=>Math.abs(v-data[i+j])<=4)) n++
    }
    return ink?n:colors.size
  })
  return [pixels,counts]
}
"""


def chrome(samples):
    from playwright.sync_api import sync_playwright
    paper, dark, orange = [245,240,227], [16,61,56], [220,72,40]
    points = [
        [(5,5,paper), (78,129,orange), (78,138.5,paper), (82,50,paper), (203,60,paper)],
        [(5,5,dark), (12,94,orange), (157,90.2,orange)],
        [(2,10,dark), (2,87.9,orange), (146,72.5,orange)],
    ]
    zones = [
        [(10,25,70,72,dark,15000), (12,101,65,9,orange,300), (109,201,89,8,orange,50),
         (90,30,100,144,None,40)],
        [(10,23,145,30,paper,5000), (10,54,140,25,paper,2000)],
        [(30,5,120,60,None,40), (4,7,15,48,paper,350)],
    ]
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        try:
            tab = browser.new_page(offline=True)
            peak = 0
            for i, (svg,w,h) in enumerate(samples):
                actual, counts = tab.evaluate(DRAW, [svg,w,h,points[i],zones[i]])
                for (x,y,target), pixel in zip(points[i], actual, strict=True):
                    delta = max(abs(a-b) for a,b in zip(target+[255],pixel))
                    require(delta <= 3, (i+1, "pixel", x,y,target,pixel))
                    peak = max(peak, delta)
                for zone, count in zip(zones[i], counts, strict=True):
                    require(count >= zone[-1], (i+1, "zone", zone, count))
            print("PASS  Chrome", browser.version, sum(map(len,points)), "solid points, maximum channel error",
                  peak, "and", sum(map(len,zones)), "text and photo zones")
        finally:
            browser.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--schemas", action="store_true")
    parser.add_argument("--chrome", action="store_true")
    args = parser.parse_args()
    design = read(ROOT / "examples/folio.design.json")
    data = read(ROOT / "examples/folio.data.json")
    issue = data["issues"][data["edition"]]
    paint = read(args.folder / "folio.paint.json")
    facts = read(args.folder / "folio.facts.json")
    trace = read(args.folder / "folio.trace.json")
    if args.schemas:
        schemas(design, paint)
    require(set(paint) == {"version", "pages", "assets", "outlines"}, "closed Paint")
    require(paint["version"] == "paint/0.2" and design["version"] == "design/0.2", "profile")
    require(facts == {"journal":dict(width=210000,height=280000,pages=1,contentPages=1),
                      "diptych":dict(width=320000,height=125000,pages=2,contentPages=2)}, "output facts")
    pages = paint["pages"]
    require(all(set(page) == {"width", "height", "ops"} for page in pages), "closed pages")
    require([(p["width"],p["height"]) for p in pages] == [(210000,280000)] + [(158000,125000)]*2, "page sizes")
    resources(design, paint, issue)
    lines, glyphs = check_trace(design, issue, pages, trace, paint["outlines"])
    samples = [inspect_svg(args.folder / f"folio.{i}.svg", page, paint) for i,page in enumerate(pages,1)]
    print(f"PASS  folio: 3 pages, {lines} lines, {glyphs} glyphs, {len(paint['outlines'])} outlines, 1 shared JPEG")
    if args.chrome:
        chrome(samples)


if __name__ == "__main__":
    main()
