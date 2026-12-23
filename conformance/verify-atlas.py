"""Verify the trusted atlas fixture from its source data, without loading the JS SDK."""
import argparse
from contextlib import contextmanager
from functools import cache
from hashlib import sha256
import json
from pathlib import Path
from struct import unpack_from
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
EXAMPLES = ROOT / "examples"
SVG = "{http://www.w3.org/2000/svg}"
INK = "#132536"


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def check(ok, *where):
    if not ok:
        raise ValueError(where)


def track(length, count, gap, index):
    """Allocate integer remainders to the leading tracks."""
    q, r = divmod(length - gap * (count - 1), count)
    check(q > 0 and 0 <= index < count, "track")
    return index * (q + gap) + min(index, r), q + int(index < r)


@cache
def cmap(face):
    """The atlas uses BMP characters and one nominal glyph per character."""
    check(face in ("han", "latin"), "font", face)
    data = (EXAMPLES / "assets/fonts" / (face + ".ttf")).read_bytes()
    def word(i):
        return unpack_from(">H", data, i)[0]
    def pointer(i):
        return unpack_from(">I", data, i)[0]
    table = next(pointer(i + 8) for i in range(12, 12 + 16 * word(4), 16) if data[i:i+4] == b"cmap")
    base = next(table + pointer(i) for i in range(table+8, table+8+8*word(table+2), 8)
                if word(table + pointer(i)) == 4)
    n = word(base + 6)
    result = {}
    for end in range(base+14, base+14+n, 2):
        start = word(end+n+2)
        delta, offset = word(end+2*n+2), end+3*n+2
        for code in range(start, word(end)+1):
            glyph = word(offset+word(offset)+2*(code-start)) if word(offset) else code
            if glyph:
                result[chr(code)] = (glyph + delta) % 65536
    return result


def rect(x, y, width, height, fill):
    return dict(op="rect", x=x, y=y, width=width, height=height, fill=fill)


class Page:
    def __init__(self, number, ops, entries, nodes):
        self.page, self.ops, self.entries, self.nodes = number, ops, entries, nodes
        self.cursor = 0
        self.points = []
        self.waves = self.ticks = self.tags = 0

    @contextmanager
    def node(self, name, box, keys=(), stack=(), visible=True):
        e = next(self.entries)
        at = (self.page, name, keys)
        check((e["output"], e["page"], e["node"]) == ("atlas", self.page, name), "trace order", at)
        check(e["keys"] == list(keys) and e.get("instances", []) == list(stack), "identity", at)
        check(e["origin"] == list(box[:2]) and e["box"] == dict(width=box[2], height=box[3]), "box", at)
        check(e["visible"] is visible, "visibility", at)
        start = self.cursor
        yield e
        check(e["paintRange"] == {"from": start, "to": self.cursor, "groups": []}, "range", at)

    def emit(self, op):
        check(self.ops[self.cursor] == op, "paint", self.page, self.cursor, op)
        self.cursor += 1

    def label(self, name, box, keys, stack, text, color=INK, em=None):
        with self.node(name, box, keys, stack) as entry:
            node = self.nodes[name]
            line, = entry["lines"]
            check(entry["spanRanges"] == [[0, len(text)]], name, keys, "text length")
            u, v, w, h = [0, 0, *box[2:]] if node["frames"] == "box" else node["frames"][0]
            check(line["interval"] == [box[0]+u, box[1]+v, w, h], name, "interval")
            baseline = h//2 + 850 if name == "tagText" else node["baseline"]
            check(line["baseline"] == box[1]+v+baseline, name, "baseline")
            glyphs = [(r["font"], g) for r in line["runs"] for g in r["glyphs"]]
            for i, ((font, g), char) in enumerate(zip(glyphs, text, strict=True)):
                check((g["start"], g["end"], g["id"]) == (i, i+1, cmap(font)[char]), name, keys, char)
                check(g["op"] == (None if char == " " else self.cursor), name, keys, i, "glyph order")
                if em:
                    check(g["advance"] == em, name, "title size")
                if g["op"] is not None:
                    self.emit(dict(op="outline", ref=self.ops[self.cursor]["ref"], x=g["x"], y=g["y"], fill=color))

    def header(self, sheet, canvas, edition):
        with self.node("sheet", canvas):
            for item in sheet["children"]:
                name = item["id"]
                if item["kind"] == "story":
                    text = {"pagination": f"PLATE     /     {self.page+1}", "date": edition}
                    self.label(name, canvas, (), (), text.get(name, item["spans"][0]["text"]))
                else:
                    with self.node(name, canvas):
                        w, h = canvas[2:] if name == "paper" else (item["width"], item["height"])
                        self.emit(rect(item["x"], item["y"], w, h, item["fill"]))

    def card(self, index, box, row, data):
        x, y, w, h = box
        place = data["sites"][row["site"]]
        ink, edge = place["ink"], place["edge"]
        key, stack = [row["take"]], ["record"]
        with self.node("resolve", box, key), self.node("record", box, key), self.node("soundCard", box, key, stack):
            with self.node("surface", box, key, stack):
                self.emit(rect(*box, {"kind":"linear", "x1":x, "x2":x+w, "from":place["tint"], "to":edge}))
            with self.node("headerBar", box, key, stack):
                self.emit(rect(x, y, w, 1180, ink))
                self.points.append((x+w//2, y+590, ink))
            self.label("identifier", box, key, stack, f"TAKE    {index+1:02}")
            with self.node("pin", box, key, stack):
                self.emit(dict(op="circle", cx=x+w-20800, cy=y+7100, r=1210, fill=ink))
            self.label("time", box, key, stack, row["time"])
            self.label("site", box, key, stack, place["name"], em=data["titleSize"])
            names = place["translation"]
            self.label("translation", box, key, stack, names.get(data["lang"], names["en"]), ink)
            with self.node("axis", box, key, stack):
                self.emit(dict(op="path", commands=[["M",x+6000,y+55700], ["L",x+86000,y+55700]],
                               fill="none", fillRule="nonzero", stroke=dict(color=ink, join="round", cap="butt",
                               width=200 if len(row["samples"]) > 30 else 320)))
            with self.node("zones", box, key, stack):
                self.signal((x+6000, y+38400, w-12000, 34600), key, row["samples"], place, data["minLevel"])
                self.descriptors((x+6000, y+78900, w-12000, 7550), key, row["tags"], ink, edge)

    def signal(self, box, key, samples, place, threshold):
        x, y, w, h = box
        stack = ["record", "plot"]
        rows = [s for s in samples if s["active"] and s["level"] >= threshold]
        with self.node("plot", box, key, ["record"]), self.node("signal", box, key, stack):
            for i, sample in enumerate(rows):
                offset, width = track(w, len(rows), self.nodes["signal"]["layout"]["gap"], i)
                left, level = x+offset, sample["level"]
                args = (left, y, width, h), key+[sample["id"]], stack
                tick = i % 5 == 0 or i == len(rows)-1
                with self.node("measure", *args), self.node("column", *args):
                    with self.node("wave", *args):
                        extent = h*level//100
                        color = place["accent"] if level >= 80 else place["ink"]
                        self.emit(rect(left, y+(h-extent)//2, width, extent, color))
                        # Stay clear of the separately painted central axis.
                        self.points.append((left+width//2, y+(h-extent)//2+extent//3, color))
                        self.waves += 1
                    with self.node("division", *args, visible=tick):
                        if tick:
                            self.emit(rect(left, y+h-320, width, 320, place["ink"]))
                            self.points.append((left+width//2, y+h-160, place["ink"]))
                            self.ticks += 1

    def descriptors(self, box, key, tags, ink, edge):
        x, y, w, h = box
        with self.node("descriptors", box, key, ["record"]):
            for i, tag in enumerate(tags):
                offset, width = track(w, 3, 1300, i)
                args = (x+offset, y, width, h), key+[tag["key"]], ["record"]
                with self.node("tagPlate", *args):
                    with self.node("tagInk", *args):
                        self.emit(rect(*args[0], ink if i == 0 else edge))
                        self.points.append((x+offset+600, y+600, ink if i == 0 else edge))
                    self.label("tagText", *args, tag["caption"], "#FFFFFF" if i == 0 else INK)
                    self.tags += 1


def inspect(folder, schemas):
    design, data = (read(EXAMPLES / f"atlas.{suffix}.json") for suffix in ("design", "data"))
    paint, trace, facts = (read(folder / f"atlas.{suffix}.json") for suffix in ("paint", "trace", "facts"))
    if schemas:
        from jsonschema import Draft202012Validator
        for key, doc in [("design-0.4", design), ("paint-0.2", paint)]:
            schema = read(ROOT / "spec" / (key + ".schema.json"))
            Draft202012Validator.check_schema(schema)
            Draft202012Validator(schema).validate(doc)
        print("PASS  design/0.4 and paint/0.2 JSON schemas")
    check((design["version"], design["expression"], paint["version"]) ==
          ("design/0.4", "cel-core/0.2", "paint/0.2"), "profiles")
    for name, font in design["resources"].items():
        check(sha256((EXAMPLES / "assets/fonts" / (name + ".ttf")).read_bytes()).hexdigest() == font["sha256"], name)
    nodes = {}
    def visit(obj):
        if isinstance(obj, dict):
            if "id" in obj and "kind" in obj:
                nodes[obj["id"]] = obj
            for v in obj.values():
                visit(v)
        elif isinstance(obj, list):
            for v in obj:
                visit(v)
    visit(design)
    output, = design["outputs"]
    layout = output["layout"]
    w, h = output["width"], output["height"]
    left, top, right, bottom = layout["padding"]
    cols, rows = data["columns"], layout["rows"]
    sessions = [r for r in data["sessions"] if r["publish"] and r["site"] in data["sites"]]
    capacity = cols*rows
    count = (len(sessions)+capacity-1)//capacity
    check(facts == {"atlas": dict(width=w, height=h, pages=count, contentPages=count)}, "facts")
    check(len(paint["pages"]) == count and count > 0, "page count")
    entries, proofs = iter(trace), []
    for p, page in enumerate(paint["pages"]):
        check((page["width"], page["height"]) == (w,h), "page geometry")
        proof = Page(p, page["ops"], entries, nodes)
        proof.header(output["background"], (0, 0, w, h), data["edition"])
        for index in range(p*capacity, min((p+1)*capacity, len(sessions))):
            row, col = divmod(index % capacity, cols)
            dx, cw = track(w-left-right, cols, data["gap"], col)
            dy, ch = track(h-top-bottom, rows, layout["gap"][1], row)
            proof.card(index, (left+dx, top+dy, cw, ch), sessions[index], data)
        check(proof.cursor == len(page["ops"]), "extra operations")
        file = folder / f"atlas.{p+1}.svg"
        xml = ET.parse(file).getroot()
        check(xml.tag == SVG+"svg" and xml.get("viewBox") == f"0 0 {w} {h}", file, "viewBox")
        symbols = {e.get("id"): e.get("d") for e in xml.iter(SVG+"path") if "id" in e.attrib}
        outlines = (v for v in page["ops"] if v["op"] == "outline")
        for op, use in zip(outlines, xml.iter(SVG+"use"), strict=True):
            commands = [str(v) for c in paint["outlines"][op["ref"]] for v in c]
            check(symbols[use.get("href")[1:]].split() == commands and
                  all(use.get(k) == str(op[k]) for k in ("x", "y", "fill")), file, "SVG glyph")
        proofs.append((file, proof))
    check(not any(True for _ in entries), "extra trace")
    total = lambda k: sum(getattr(proof,k) for _,proof in proofs)
    print(f"PASS  atlas: {count} pages, {len(sessions)}/{len(data['sessions'])} cards, "
          f"{total('waves')} samples, {total('ticks')} ticks, {total('tags')} tags, "
          f"{len(trace)} trace entries, {total('cursor')} operations")
    return proofs, w, h


def chrome(proofs, width, height):
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        tab = browser.new_page(offline=True)
        count = maximum = 0
        for file, proof in proofs:
            pixels = tab.evaluate("""async ([svg,w,h,points]) => {
              const image = new Image()
              image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
              await image.decode()
              const ctx = new OffscreenCanvas(w/100,h/100).getContext('2d',{willReadFrequently:true})
              ctx.drawImage(image,0,0,w/100,h/100)
              return points.map(([x,y])=>Array.from(ctx.getImageData(Math.floor(x/100),Math.floor(y/100),1,1).data))
            }""", [file.read_text(encoding="utf8"), width, height, proof.points])
            for (x, y, color), pixel in zip(proof.points, pixels, strict=True):
                delta = max(abs(a-b) for a,b in zip(bytes.fromhex(color[1:]+"ff"), pixel, strict=True))
                check(delta <= 2, file, x, y, color, pixel)
                maximum = max(maximum, delta)
                count += 1
        print("PASS  Chrome", browser.version, count, "sampled colors, maximum channel error", maximum)
        browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--schemas", action="store_true")
    parser.add_argument("--chrome", action="store_true")
    args = parser.parse_args()
    result = inspect(args.folder, args.schemas)
    if args.chrome:
        chrome(*result)
