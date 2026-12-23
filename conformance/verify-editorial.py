"""Check the three trusted editorial exports. The checks use no SDK code or generated goldens."""
import argparse
import base64
from collections import Counter, defaultdict
from functools import cache
from hashlib import sha256
from itertools import groupby
import json
from pathlib import Path
import re
from struct import unpack_from
import xml.etree.ElementTree as ET


ROOT = Path(__file__).resolve().parents[1]
EXAMPLES = ROOT / "examples"
SVG = "{http://www.w3.org/2000/svg}"


def require(ok, label):
    if not ok:
        raise ValueError(label)


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def schemas():
    from jsonschema import Draft202012Validator
    checks = []
    for name in ("design-0.3", "paint-0.2"):
        schema = read(ROOT / "spec" / (name + ".schema.json"))
        Draft202012Validator.check_schema(schema)
        checks.append(Draft202012Validator(schema))
    return checks


@cache
def cmap(face):
    """Read the fixtures' BMP cmap format 4 to check nominal letters and numerals."""
    require(face in ("latin", "song"), "unknown nominal face")
    raw = (EXAMPLES / "assets/fonts" / (face + ".ttf")).read_bytes()
    def u16(i):
        return unpack_from(">H", raw, i)[0]
    def u32(i):
        return unpack_from(">I", raw, i)[0]
    table = next(u32(i+8) for i in range(12, 12 + 16*u16(4), 16) if raw[i:i+4] == b"cmap")
    sub = next(table + u32(i+4) for i in range(table+4, table+4 + 8*u16(table+2), 8)
               if u16(table + u32(i+4)) == 4)
    count = u16(sub+6)//2
    result = {}
    for i in range(count):
        end = sub + 14 + 2*i
        start = end + 2*count + 2
        delta = start + 2*count
        offsets = delta + 2*count
        distance = u16(offsets)
        for code in range(u16(start), u16(end)+1):
            glyph = u16(offsets + distance + 2*(code-u16(start))) if distance else code
            if glyph:
                result[chr(code)] = (glyph + u16(delta)) % 65536
    return result


def check_source(entry, value):
    for line in entry["lines"]:
        for run in line["runs"]:
            for g in run["glyphs"]:
                s = value[g["start"]:g["end"]]
                require((g["op"] is None) == s.isspace(), (entry["node"], "empty ink", s))
                if len(s) == 1 and s.isalnum() and run["font"] in ("latin", "song"):
                    require(g["id"] == cmap(run["font"])[s], (entry["node"], "glyph", s))


def check_label(entry, value):
    require(entry["spanRanges"] == [[0, len(value)]], (entry["node"], "label length"))
    check_source(entry, value)


def cover(intervals, left, right):
    for a,b in sorted(intervals):
        require(a == left < b <= right, ("cluster gap/overlap", left, a, b))
        left = b
    require(left == right, ("uncovered suffix", left, right))


def geometry(entry):
    return (*entry["origin"], entry["box"]["width"], entry["box"]["height"])


def check_instances(design, entries):
    """Check equations on solved boxes, independent of the solver's evaluation order."""
    nodes = {}
    def visit(obj):
        if isinstance(obj, list):
            for item in obj:
                visit(item)
        elif isinstance(obj, dict):
            if "id" in obj and "kind" in obj:
                nodes[obj["id"]] = obj
            for child in obj.values():
                visit(child)
    visit(design)
    index = {(tuple(e["keys"]), tuple(e.get("instances", [])), e["node"]): e for e in entries}
    require(len(index) == len(entries), "duplicate page-local occurrence")
    for (keys, stack, name), parent in index.items():
        if not parent["visible"]:
            continue
        node = nodes[name]
        if node["kind"] == "use":
            component = design["components"][node["component"]]
            instance = index[keys, stack + (name,), component["body"]["id"]]
            require(geometry(instance) == geometry(parent) and instance["paintRange"] == parent["paintRange"],
                    (keys, stack, name, "component identity"))
        if node["kind"] != "constraints":
            continue
        outer = geometry(parent)
        for child in node["children"]:
            child_id = child["body"]["id"]
            box = geometry(index[keys, stack, child_id])
            for i, axis in enumerate(("horizontal", "vertical")):
                rule = child[axis]
                base = outer[i]
                if "after" in rule:
                    peer = geometry(index[keys, stack, rule["after"]])
                    base = peer[i] + peer[i+2]
                end = box[i] + box[i+2]
                values = dict(start=box[i]-base, end=outer[i]+outer[i+2]-end, size=box[i+2])
                require(min(values.values()) >= 0 and values["size"] > 0 and
                        all(values[k] == v for k,v in rule.items() if k != "after"), (child_id, axis, box))


def check_page(design, entries, page, tally):
    ops = page["ops"]
    check_instances(design, entries)
    traced = []
    for item in entries:
        area = item["paintRange"]
        require(not area["groups"] and 0 <= area["from"] <= area["to"] <= len(ops), "paint range")
        if not item["visible"]:
            require(area["from"] == area["to"], "hidden operation")
        for line in item.get("lines", []):
            tally["lines"] += 1
            runs = line["runs"]
            cover([(r["start"],r["end"]) for r in runs], line["start"], line["end"])
            length = line["interval"][3 if line["direction"] == "ttb" else 2]
            require(sum(r["advance"] for r in runs) == line["advance"] <= line["used"] <= length, "line width")
            if "spacing" in line:
                s = line["spacing"]
                require(min(s["natural"],s["compressed"],s["stretched"]) >= 0 and
                        s["natural"] - s["compressed"] + s["stretched"] == line["advance"], "spacing balance")
                require(not s["justified"] or line["used"] == length, "justified width")
                tally["justified"] += s["justified"]
                tally["compressed"] += s["compressed"] > 0
            for run in runs:
                glyphs = run["glyphs"]
                cover({(g["start"],g["end"]) for g in glyphs},run["start"],run["end"])
                require(sum(g["advance"] for g in glyphs) == run["advance"], "run advance")
                for g in glyphs:
                    i = g["op"]
                    require(g["id"] > 0, "missing glyph")
                    if i is None:
                        continue
                    require(area["from"] <= i < area["to"] and
                            (ops[i]["op"], ops[i]["x"], ops[i]["y"]) == ("outline",g["x"],g["y"]),
                            (item["node"], "trace/paint", i))
                    traced.append(i)
    require(traced == [i for i,v in enumerate(ops) if v["op"] == "outline"], "painted glyph order")


def flow(output, data, pages, tally):
    layout, story = output["layout"], output["body"]
    text, ranges = "", []
    for span in story["spans"]:
        s = span["text"]
        if isinstance(s, dict):
            # These fixtures use only a field name optionally followed by one explicit LF.
            match = re.fullmatch(r"root\.(\w+)( \+ '\\n')?", s["cel"])
            require(match, ("unexpected story binding", s))
            s = data[match[1]] + ("\n" if match[2] else "")
        ranges.append([len(text), len(text)+len(s)])
        text += s
    require(len(text.encode("utf-16-le")) == len(text)*2, "fixture must use BMP characters")
    cursor = 0
    paragraphs = defaultdict(list)
    for number, items in enumerate(pages):
        by_id = {e["node"]: e for e in items}
        block = by_id[story["id"]]
        check_label(by_id["pageNumber"], str(number+1))
        check_source(block, text)
        require(block["spanRanges"] == ranges and block["slice"][0] == cursor and block["lines"], "page start")
        frames = story["frames"]
        if number == 0:
            frames = layout.get("firstFrames", frames)
        elif number % 2:
            frames = layout.get("evenFrames", frames)
        exclusions = []
        for figure in story.get("figures", []):
            at = by_id[figure["image"]["id"]]
            require(at["visible"] == (number == 0), "opening image")
            if at["visible"]:
                l,t,r,b = figure["gutter"]
                x,y,w,h = at["imageBox"]
                exclusions.append((x-l,y-t,x+w+r,y+h+b))
        previous = None
        for line in block["lines"]:
            a,b,c = (line[k] for k in ("start","end","consumedTo"))
            require(a == cursor <= b <= c <= len(text) and "\n" not in text[a:b]
                    and re.fullmatch(" *\n?", text[b:c]), (story["id"], number, "text interval", cursor,a,b,c))
            paragraphs[text.count("\n",0,a)].append((number, line["frame"]))
            cursor = c
            x,y,w,h = line["interval"]
            fx,fy,fw,fh = frames[line["frame"]]
            vertical = story.get("writingMode") == "vertical-rl"
            require((line["direction"] == "ttb") == vertical and
                    fx <= x < x+w <= fx+fw and fy <= y < y+h <= fy+fh, "frame master")
            require(all(x+w <= l or x >= r or y+h <= t or y >= btm for l,t,r,btm in exclusions), "text on photo")
            order = (line["frame"], -x if vertical else y)
            require(previous is None or previous < order, "frame progression")
            previous = order
            if "spacing" in line:
                s = line["spacing"]
                last = c == len(text) or "\n" in text[b:c]
                require(not last or not (s["stretched"] or s["justified"]), "paragraph end spacing")
            for r in line["runs"]:
                if "orientation" in r:
                    style = story["spans"][r["span"]]
                    require(style["orientation"] == r["orientation"] and
                            ranges[r["span"]] == [r["start"],r["end"]], "split rotated unit")
                    if r["orientation"] == "combine":
                        require(r["advance"] == style["size"], "combined digit advance")
        require(cursor == block["slice"][1], "page end")
    require(cursor == len(text), "missing source tail")
    for frames in paragraphs.values():
        counts = [len(list(part)) for _,part in groupby(frames)]
        for before, after in zip(counts, counts[1:]):
            require(before >= layout.get("orphans",1) and after >= layout.get("widows",1), ("widows/orphans", counts))
            tally["splits"] += 1
    tally["units"] += cursor


def grid(layout, data, entries):
    left,top,right,bottom = layout["padding"]
    cols,rows = layout["columns"],layout["rows"]
    dx,dy = layout["gap"]
    def slot(index, extent, count, gap):
        size, extra = divmod(extent-gap*(count-1), count)
        return (size+gap)*index + min(extra,index), size + int(index < extra)
    for page, items in enumerate(entries):
        slots = data["slots"][page*cols*rows:(page+1)*cols*rows]
        require([e["keys"] for e in items if e["node"] == "pass"] == [[s["id"]] for s in slots], "ticket order")
        for i,s in enumerate(slots):
            card = {e["node"]:e for e in items if e["keys"] == [s["id"]]}
            w,h = geometry(next(e for e in items if e["node"] == "sheet"))[2:]
            x,cw = slot(i%cols,w-left-right,cols,dx)
            y,ch = slot(i//cols,h-top-bottom,rows,dy)
            require(geometry(card["pass"]) == (left+x,top+y,cw,ch), "cell size")
            require(card["serial"]["instances"] == ["pass","badge"] and
                    card["goldPin"]["visible"] == s["feature"], "nested badge")
            event = data["events"][s["event"]]
            names = event["name"]
            for key, text in (("name",names["zh"]), ("translation",names.get(s["locale"],names["en"])),
                              ("serial",s["number"]), ("dayTime",s["hour"]), ("place",event["hall"])):
                check_label(card[key],text)
            yield page, card["cardFill"], event["ink"]


def svg_check(file, page, paint):
    svg = file.read_text(encoding="utf-8")
    doc = ET.fromstring(svg)
    w,h = page["width"],page["height"]
    require(doc.get("viewBox") == f"0 0 {w} {h}", file.name)
    for key in ("width","height"):
        v = doc.get(key)
        require(v.endswith("mm") and float(v[:-2]) == page[key]/1000, file.name)
    defs = {el.get("id"):el for el in doc.iter() if "id" in el.attrib}
    images = [el for el in doc.iter(SVG+"image")]
    require(len(images) == sum(op["op"] == "clip" for op in page["ops"]), "embedded image count")
    for image in images:
        require(image.get("href") == "data:image/jpeg;base64," + paint["assets"]["coast"]["base64"], "JPEG bytes")
    outlines = [op for op in page["ops"] if op["op"] == "outline"]
    uses = [el for el in doc.iter(SVG+"use") if "x" in el.attrib]
    for el,op in zip(uses, outlines, strict=True):
        symbol = defs[el.get("href").removeprefix("#")]
        require(all(el.get(k) == str(op[k]) for k in ("x","y","fill")) and
                symbol.get("d").split() == [str(v) for c in paint["outlines"][op["ref"]] for v in c],
                (file.name, "resolved glyph placement"))
    require(not list(doc.iter(SVG+"text")), "external text")
    return svg


def inspect(name, folder, checks):
    design,data = (read(EXAMPLES / f"{name}.{k}.json") for k in ("design","data"))
    paint,trace,facts = (read(folder / f"{name}.{k}.json") for k in ("paint","trace","facts"))
    for validator, doc in zip(checks,[design,paint]):
        validator.validate(doc)
    require(design["version"] == "design/0.3" and paint["version"] == "paint/0.2", "versions")
    require(set(facts) == {o["id"] for o in design["outputs"]}, "output facts")
    for key, asset in paint["assets"].items():
        require(sha256(base64.b64decode(asset["base64"], validate=True)).hexdigest()
                == asset["sha256"] == design["resources"][key]["sha256"], "asset hash")
    pages = paint["pages"]
    first = 0
    tally = Counter()
    order = []
    for output in design["outputs"]:
        key, layout = output["id"], output["layout"]
        f = facts[key]
        count, padded = f["contentPages"],f["pages"]
        multiple = layout.get("pageMultiple",1)
        require(0 < count <= padded == ((count+multiple-1)//multiple)*multiple <= layout.get("maxPages",512),
                (name,key,"padding"))
        segment = pages[first:first+padded]
        require(len(segment) == padded, "delivery page count")
        width = output["width"]
        if key == "cover":
            inside = facts["inside"]
            require(output["after"] == ["inside"] and first == 0, "cover dependencies/delivery")
            spine = next(e for e in trace if e["node"] == "spine")
            op = segment[0]["ops"][spine["paintRange"]["from"]]
            # The fixture's dimensional coefficient is the paper thickness per physical page.
            expr = next(n for n in output["body"]["children"] if n["id"] == "spine")["width"]["cel"]
            thickness = int(re.fullmatch(r"facts\.inside\.pages \* (\d+)",expr)[1])
            width = 2*inside["width"] + thickness*inside["pages"]
            require(op["width"] == thickness*inside["pages"] and op["x"] == inside["width"], "spine")
        elif layout["kind"] == "grid":
            width = data["width"]
        require((f["width"],f["height"]) == (width,output["height"]), "physical facts")
        groups = []
        for number,page in enumerate(segment):
            require((page["width"],page["height"]) == (width,f["height"]), "page dimensions")
            require(bool(page["ops"]) == (number < count), "blank padding")
            if number < count:
                entries = [e for e in trace if e["output"] == key and e["page"] == number]
                require(entries, "missing trace page")
                check_page(design, entries, page, tally)
                groups.append(entries)
                order.extend(entries)
        if layout["kind"] == "flow":
            flow(output, data, groups, tally)
        elif layout["kind"] == "grid":
            capacity = layout["columns"]*layout["rows"]
            require((len(data["slots"])+capacity-1)//capacity == count, "ticket sheets")
            for number,entry,ink in grid(layout, data, groups):
                op = segment[number]["ops"][entry["paintRange"]["from"]]
                require(op["fill"] == ink and tuple(op[k] for k in ("x","y","width","height")) == geometry(entry),
                        "ticket color or dimensions")
        else:
            require(count == 1, "single page")
        first += padded
    require(first == len(pages) and trace == order, "output order, unknown or extra pages")
    if tally["units"]:
        require(tally["compressed"] and tally["justified"] and tally["splits"], "missing flow evidence")
    samples = []
    for i,page in enumerate(pages,1):
        svg = svg_check(folder / f"{name}.{i}.svg", page, paint)
        samples.append((f"{name}.{i}",svg,page,paint["outlines"]))
    print(f"PASS  {name}: {len(pages)} pages, {tally['lines']} lines, {tally['units']} flow units, "
          f"{tally['splits']} paragraph splits, {tally['compressed']} compressed, {tally['justified']} justified")
    return samples


def probes(page, contours):
    """Compute check locations from the resolved geometry, without fixed page or line coordinates."""
    if not page["ops"]:
        return [["blank",0,0,page["width"],page["height"],None]]
    checks, glyphs = [], []
    curve = False
    for op in page["ops"]:
        if op["op"] == "outline":
            points = [(x+op["x"],y+op["y"]) for c in contours[op["ref"]] for x,y in zip(c[1::2],c[2::2])]
            xx,yy = zip(*points)
            glyphs.append(["ink",min(xx),min(yy),max(xx)-min(xx),max(yy)-min(yy),op["fill"]])
        elif op["op"] == "clip":
            checks.append(["photo",op["x"],op["y"],op["width"],op["height"],None])
        elif op["op"] == "path" and not curve and op.get("stroke",{}).get("width",0) >= 500:
            move, cubic = op["commands"][:2]
            if move[0] == "M" and cubic[0] == "C":
                # Cubic Bezier at t=1/2, well away from caps and joins.
                x,y = [(move[i]+3*cubic[i]+3*cubic[i+2]+cubic[i+4])/8 for i in (1,2)]
                checks.append(["curve",x,y,0,0,op["stroke"]["color"]])
                curve = True
    if glyphs:
        checks.append(max(glyphs,key=lambda g:g[3]*g[4]))
    require(checks, "no raster probe")
    return checks


DRAW = """
async ([svg,w,h,checks]) => {
  const image = new Image()
  image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
  await image.decode()
  const canvas=new OffscreenCanvas(Math.round(w/100),Math.round(h/100))
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  ctx.drawImage(image,0,0,canvas.width,canvas.height)
  return checks.map(([kind,x,y,dx,dy,color])=>{
    const px=Math.floor(x*canvas.width/w), py=Math.floor(y*canvas.height/h)
    if(kind==='curve') return Array.from(ctx.getImageData(px,py,1,1).data)
    const data=ctx.getImageData(px,py,Math.ceil(dx*canvas.width/w),Math.ceil(dy*canvas.height/h)).data
    const rgb=color ? color.slice(1).match(/../g).map(v=>parseInt(v,16)) : null
    const bins=new Set()
    let count=0
    for(let i=0;i<data.length;i+=4){
      if(kind==='blank'){ if(data[i+3]) count++; continue }
      if(data[i+3]<252) continue
      if(kind==='photo') bins.add((data[i]>>4)*256+(data[i+1]>>4)*16+(data[i+2]>>4))
      else if(rgb.every((v,j)=>Math.abs(v-data[i+j])<=4)) count++
    }
    return kind==='photo'?bins.size:count
  })
}
"""


def chrome(samples):
    from playwright.sync_api import sync_playwright
    counts = Counter()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        try:
            tab = browser.new_page(offline=True)
            for key,svg,page,contours in samples:
                checks = probes(page,contours)
                values = tab.evaluate(DRAW,[svg,page["width"],page["height"],checks])
                for check,value in zip(checks,values,strict=True):
                    kind = check[0]
                    if kind == "curve":
                        expected = bytes.fromhex(check[-1][1:] + "ff")
                        ok = max(abs(a-b) for a,b in zip(expected,value)) <= 4
                    else:
                        ok = value == 0 if kind == "blank" else value >= (40 if kind == "photo" else 10)
                    require(ok, (key,kind,value))
                    counts[kind] += 1
            require(counts["curve"] and counts["ink"] and counts["photo"], "representative samples")
            print("PASS  Chrome", browser.version, "raster checks", dict(counts))
        finally:
            browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--schemas", action="store_true")
    parser.add_argument("--chrome", action="store_true")
    args = parser.parse_args()
    validators = schemas() if args.schemas else []
    samples = []
    for example in ("magazine","volume","festival"):
        samples.extend(inspect(example, args.folder, validators))
    if validators:
        print("PASS  design/0.3 and paint/0.2 JSON schemas for all three fixtures")
    if args.chrome:
        chrome(samples)
