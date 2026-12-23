"""Recompute both trusted collections fixtures and check emitted pages without the JS SDK."""
import argparse
from decimal import Decimal
from itertools import groupby
from pathlib import Path
import runpy
from types import SimpleNamespace
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
helpers = runpy.run_path(str(ROOT / "conformance/verify-atlas.py"))
read, check, cmap, SVG = (helpers[k] for k in ("read", "check", "cmap", "SVG"))
LIGATURES = dict(zip(("ff", "fi", "fl", "ffi", "ffl"), "\ufb00\ufb01\ufb02\ufb03\ufb04"))


def grouped(rows, key, aggregate):
    buckets = {}
    for row in rows:
        buckets.setdefault(key(row), []).append(row)
    return dict(rows=rows, total=aggregate(rows),
                groups=[dict(key=k, rows=v, total=aggregate(v)) for k, v in buckets.items()])


def assortment(data):
    def aggregate(items):
        prices = [Decimal(r["price"]) for r in items]
        return dict(count=len(items), floor=str(min(prices)), ceiling=str(max(prices)))
    rows = [dict(sku=sku, product=p, price=p["offer"] if p["offer"] is not None else p["price"])
            for sku, p in sorted(data["products"].items()) if data["available"] and p["publish"]]
    rows.sort(key=lambda r: (r["product"]["collection"], r["product"]["rank"], Decimal(r["price"])))
    return grouped(rows, lambda r: r["product"]["collection"], aggregate)


def ledger(data):
    def aggregate(items):
        money = [Decimal(r["value"]) for r in items]
        return dict(count=len(items), units=sum(r["qty"] for r in items), net=str(sum(money)),
                    highest=str(max(money)), lowest=str(min(money)))
    rows = []
    for sale in data["sales"]:
        if not sale["posted"] or not data["start"] <= sale["day"] <= data["end"]:
            continue
        product = data["products"][sale["sku"]]
        rate = sale["override"] if sale["override"] is not None else product["price"]
        rows.append(dict(number=sale["id"], branch=sale["shop"], date=sale["day"], qty=sale["units"],
                         name=product["name"], note=sale["note"], rate=rate, value=str(Decimal(rate)*sale["units"])))
    rows.sort(key=lambda r: (r["date"], r["number"]))
    lines = grouped(rows, lambda r: r["branch"], aggregate)
    groups = sorted(lines["groups"], key=lambda g: (-Decimal(g["total"]["net"]), data["shops"][g["key"]]))
    total = dict(count=len(groups), net=str(sum(Decimal(g["total"]["net"]) for g in groups)))
    return dict(lines=lines, branches=dict(rows=groups, total=total))


def text(entry, ops, expected, color=None):
    """The fixtures use left-to-right BMP text with a few Latin ligatures."""
    pos, op = 0, entry["paintRange"]["from"]
    for line in entry["lines"]:
        check(pos == line["start"], entry["node"], "line start")
        for run in line["runs"]:
            for g in run["glyphs"]:
                cluster = expected[g["start"]:g["end"]]
                char = LIGATURES.get(cluster, cluster)
                check(g["start"] == pos and cmap(run["font"]).get(char) == g["id"], entry["node"], pos, cluster)
                pos = g["end"]
                if cluster.isspace():
                    check(g["op"] is None, "space")
                    continue
                p = ops[op]
                check(g["op"] == op and p["op"] == "outline" and p["x"] == g["x"] and p["y"] == g["y"]
                      and (not color or p["fill"] == color), "glyph paint", entry["node"], op)
                op += 1
        stop = line["consumedTo"]
        check(pos <= stop and not expected[pos:stop].strip(), entry["node"], "line end")
        pos = stop
    check(pos == len(expected) and op == entry["paintRange"]["to"], entry["node"], expected, pos)


def svg_page(file, page, outlines, w, h):
    xml = ET.parse(file).getroot()
    check(xml.get("viewBox") == f"0 0 {w} {h}" and (page["width"], page["height"]) == (w, h), file)
    paths = {e.get("id"): e.get("d").split() for e in xml.iter(SVG+"path") if e.get("id")}
    glyphs = (op for op in page["ops"] if op["op"] == "outline")
    for use, op in zip(xml.iter(SVG+"use"), glyphs, strict=True):
        d = [str(n) for cmd in outlines[op["ref"]] for n in cmd]
        check(paths[use.get("href")[1:]] == d and all(use.get(k) == str(op[k]) for k in ("x", "y", "fill")),
              file, "SVG glyph", op["ref"])


def inspect(args, name):
    source = ROOT / "examples"
    design, data = [read(source / f"{name}.{k}.json") for k in ("design", "data")]
    views, trace, facts, paint = [read(args.folder / f"{name}.{k}.json") for k in ("views", "trace", "facts", "paint")]
    if args.schemas:
        from jsonschema import Draft202012Validator
        for kind, doc in (("design-0.5", design), ("paint-0.2", paint)):
            Draft202012Validator(read(ROOT / f"spec/{kind}.schema.json")).validate(doc)
    catalog = name == "catalog"
    expected = dict(assortment=assortment(data)) if catalog else ledger(data)
    check(views == expected, name, "views")
    groups = expected["assortment"]["groups"] if catalog else expected["branches"]["rows"]
    total = expected["assortment" if catalog else "lines"]["total"]
    records = [(g["key"], i, row, g) for g in groups for i, row in enumerate(g["rows"])]
    out = design["outputs"][0]
    section, layout = out["body"], out["layout"]
    head, detail, foot = [section[k] for k in ("header", "body", "footer")]
    nodes = {r["id"] for r in (section, head, detail, foot)}
    left, top, right, bottom = layout["padding"]
    w, h = out["width"], out["height"] if catalog else data["pageHeight"]
    check(facts == {out["id"]: dict(width=w, height=h, pages=3, contentPages=3)} and len(paint["pages"]) == 3, name)
    check([e["page"] for e in trace] == sorted(e["page"] for e in trace)
          and all(e["output"] == out["id"] and e["page"] in range(3) for e in trace), "trace pages")
    proofs = []
    for page, count in enumerate((4, 3, 3) if catalog else (9, 9, 7)):
        file = args.folder / f"{name}.{page+1}.svg"
        sheet = paint["pages"][page]
        svg_page(file, sheet, paint["outlines"], w, h)
        ops = sheet["ops"]
        entries = [e for e in trace if e["page"] == page]
        index = {(e["node"], *e["keys"]): e for e in entries}
        check(len(entries) == len(index), file, "duplicate trace key")
        structure = []
        points = [(2000, 2000, "#F9F8F2" if catalog else "#FFFFFF")]
        y = top

        def sample(entry, fill):
            x, yy = entry["origin"]
            check(ops[entry["paintRange"]["from"]] == dict(op="rect", x=x, y=yy, fill=fill, **entry["box"]),
                  file, entry["node"], entry["keys"], "background")
            points.append((x+500, yy+500, fill))

        def labels(keys, **strings):
            for node, value in strings.items():
                text(index[(node, *keys)], ops, str(value))

        def row(spec, keys, fill=None):
            nonlocal y
            node = spec["id"]
            structure.append((node, *keys))
            entry = index[(node, *keys)]
            a, b, c, d = spec["padding"]
            gap, cells = spec.get("gap", 0), spec["cells"]
            flex = w-left-right-a-c-gap*(len(cells)-1)-sum(t["width"] for t in cells if isinstance(t["width"], int))
            x, heights = left+a, []
            for cell in cells:
                child = index[(cell["body"]["id"], *keys)]
                width = flex if isinstance(cell["width"], dict) else cell["width"]
                height = cell["height"]
                if height == "auto":
                    height = len(child["lines"])*cell["body"]["lineHeight"]
                heights.append(height)
                check(child["origin"] == [x, y+b] and child["box"]["width"] == width, node, keys, "cell")
                x += gap+width
            for cell in cells:
                child = index[(cell["body"]["id"], *keys)]
                cell_height = max(heights) if cell["height"] == "auto" else cell["height"]
                check(child["box"]["height"] == cell_height, node, keys, "cell height")
            height = max(heights)+b+d
            check(entry["fragment"] == dict(index=0, first=True, last=True) and entry["origin"] == [left, y]
                  and entry["box"] == dict(width=w-left-right, height=height) and y+height <= h-bottom, node, keys)
            if fill:
                sample(entry, fill)
            y += height+layout["gap"]

        if catalog:
            labels([], edition="CATALOGUE     /     "+data["asOf"], count=f'{total["count"]} OBJECTS    ·    CNY',
                   page=f"06     /     {page+1}")
        else:
            labels([], period=data["summary"], metricOne=total["net"], metricTwo=total["units"],
                   metricThree=total["count"], metricFour=len(groups), footPage=f"PAGE   /   {page+1}")
        for key, part in groupby(records[:count], key=lambda r: r[0]):
            block = list(part)
            sub = block[0][3]["total"]
            start = y
            structure.append((section["id"], key))
            row(head, [key], "#132828" if catalog else "#DDE5FC")
            if catalog:
                labels([key], groupName=key+"       "+data["sections"][key], groupCount=f'{sub["count"]}   ITEMS')
            else:
                labels([key], location=data["shops"][key], headCount=f'{sub["count"]}    ENTRIES')
            for _, i, r, _ in block:
                keys = [key, r["sku" if catalog else "number"]]
                if catalog:
                    row(detail, keys)
                    p = r["product"]
                    labels(keys, description=p["name"]+"   /   "+p["zh"]+"\n"+p["info"],
                           amount="CNY  "+r["price"]+("\nSPECIAL" if p["offer"] is not None else ""))
                    sample(index[("artwork", *keys)], p["mat"])
                    swatches = [e for e in entries if e["node"] == "swatch" and e["keys"][:2] == keys]
                    for e, shade in zip(swatches, p["shades"], strict=True):
                        check(e["keys"] == keys+[shade["code"]], keys, "swatch")
                        sample(e, shade["color"])
                else:
                    row(detail, keys, "#FAFBFF" if i % 2 else "#FFFFFF")
                    description = r["name"]+("\n"+r["note"] if r["note"] else "")
                    for j, value in enumerate((r["date"], r["number"], description, r["qty"], r["rate"], r["value"])):
                        ink = "#C3452D" if r["qty"] < 0 else "#131F37"
                        text(index[(f"field{j}", *keys)], ops, str(value), ink if j in (3, 5) else None)
            if block[-1][1]+1 == sub["count"]:
                row(foot, [key], None if catalog else "#131F37")
                if catalog:
                    labels([key], range=f'PRICE RANGE      /      CNY  {sub["floor"]}   –   {sub["ceiling"]}')
                else:
                    labels([key], subQty=sub["units"], subNet="CNY   "+sub["net"])
            fragment = index[section["id"], key]
            check(fragment["origin"] == [left, start] and fragment["box"] == dict(width=w-left-right, height=y-start-layout["gap"]),
                  file, key, "section box")
        records = records[count:]
        check([k for k in index if k[0] in nodes] == structure, file, "section order")
        proofs.append((file, SimpleNamespace(points=points)))
    check(not records, "missing records")
    print("PASS ", name, total, "3 pages", len(trace), "trace entries")
    if args.chrome:
        helpers["chrome"](proofs, w, h)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--schemas", action="store_true")
    parser.add_argument("--chrome", action="store_true")
    options = parser.parse_args()
    for fixture in ("catalog", "report"):
        inspect(options, fixture)
