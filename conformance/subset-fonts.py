"""Rebuild the static OpenType fixtures. Requires fonttools 4.63.0, never used by the SDK."""

import argparse
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from urllib.request import urlopen
from xml.etree.ElementTree import fromstring

import fontTools
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont


ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / "examples/assets/fonts"
CACHE = ROOT / "out/font-work"
REV = "ba5b6e57f9ba58c967fbe54dafb5eaa12fcc77c9"
GOOGLE = f"https://raw.githubusercontent.com/google/fonts/{REV}/ofl"
CLDR = "https://raw.githubusercontent.com/unicode-org/cldr/release-47"
FONTS = {
    "song": (
        "notoserifsc", "NotoSerifSC%5Bwght%5D.ttf",
        "050080d9255a86808f2945bffac582b31ef32bc36411ce29563b4961670c66f9",
        "5e0da210fb04058a8c0087985d2d456b931c2579811a49655721d3cf0c36b6d6",
    ),
    "han": (
        "notosanssc", "NotoSansSC%5Bwght%5D.ttf",
        "a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da",
        "1c05c68c34f9708415aada51f17e1b0092d2cea709bf4a94cd38114f9e73d7d9",
    ),
    "latin": (
        "notosans", "NotoSans%5Bwdth,wght%5D.ttf",
        "bfb7bb691513f12e734dc346c03a03f784912432d7e3fa8e56efcf906fe86b3d",
        "cee9892f9f0cc8fe882c9e9537ee6a89621d86ee7ceaf70b02e2b2b1c25c061a",
    ),
    "arabic": (
        "notosansarabic", "NotoSansArabic%5Bwdth,wght%5D.ttf",
        "63111b5b2e074dd48cc67692e0a2726d86ee94c1c37fe8598257b7b4e87e869e",
        "07fc70bfeb985cc1a87a8587d0a0c80bab11c86c9dc3fd95b6f0cb332f983e96",
    ),
}
HAN_TEXT = (
    "山海之间城市与自然共生的设计观察日光从林间穿过，落在潮水和岩石上。"
    "沿着海岸线向北，山脉、河流与街道交叠成新的风景。下一站是面向所有人的展览："
    "从清晨到夜晚，听见多种语言在同一空间里相遇。「潮汐」专题特刊二〇二六年十月"
    "开放时间地点艺术馆入口免费预约参观指南。风从海上来，字在纸上走。图文实验室"
    "排版世界你好中文测试甲乙丙丁一二三四五六七八九十。！？——（）《》；：、…“”"
    "字体塑形图像混排资源外部边界对齐横竖段首尾标点禁则回退字体连接字符"
    "展厅导览工作坊摄影编辑出版记录邀请函海报封面目录票证多语言欢迎来到"
    "岛屿森林博物馆建筑空间声音色彩光影沿岸地貌海洋城市自然展览特别策划"
    "花卉春夏秋冬晴雨雪湖泊杭州深圳广州市上海北京南京苏州武汉东京纽约京都"
    "版式平面设计通用手册导视新刊蜿蜒流动橙蓝紫淡碧绿红黄白黑相册绘画水墨"
    "幕布亮相访问票价展期周末欢迎预约预览日期地址报名须知杂志节日系列主题"
    "浪潮晨曦黎明黄昏暮色山谷大地植物标本昆虫生态纹理跨境沟通色谱静谧繁星"
    "书籍书脊出版印刷收藏顺序帧列栅格顺延换行符号英文符字重缩放旋转坐标"
)


def source(name, url, expected):
    file = CACHE / name
    if file.exists():
        data = file.read_bytes()
    else:
        with urlopen(url, timeout=60) as response:
            data = response.read(32 * 1024 * 1024)
    if sha256(data).hexdigest() != expected:
        raise ValueError(f"Incorrect source digest for {name}")
    if not file.exists():
        file.write_bytes(data)
    return data


def ranges(*spans):
    return {n for start, end in spans for n in range(start, end + 1)}


def repertoire():
    zh = source("zh.xml", CLDR + "/common/main/zh.xml",
                "97fea2cfdb7bfe59a4e0ce712ca2e6ccba67ef211957296f60365c9f84b24d52")
    chars = fromstring(zh).findtext("characters/exemplarCharacters")
    han = {ord(c) for c in chars if "\u4e00" <= c <= "\u9fff"}
    if len(han) != 2210:
        raise ValueError("Expected 2,210 Chinese exemplar characters")
    sample = "".join((ROOT / "examples" / (title+"."+kind+".json")).read_text(encoding="utf-8")
                     for title in ["magazine","volume","festival"] for kind in ["design","data"])
    return {
        "song": {ord(c) for c in sample if 0x4E00 <= ord(c) <= 0x9fff} | ranges(
            (0x2010, 0x203B), (0x3000, 0x303F), (0xFF01, 0xFF60)
        ),
        "han": han | set(map(ord, HAN_TEXT)) | ranges(
            (0x2010, 0x203B), (0x3000, 0x303F), (0xFF01, 0xFF60), (0xFFE0, 0xFFE6)
        ) | {0xB7},
        "latin": ranges(
            (0x20, 0x7E), (0xA0, 0x24F), (0x2B0, 0x36F), (0x1E00, 0x1EFF),
            (0x2000, 0x206F), (0x20A0, 0x20CF), (0xFB00, 0xFB06)
        ) | {0x2122, 0x212B, 0x2212},
        "arabic": ranges(
            (0x20, 0x40), (0x600, 0x6FF), (0x750, 0x77F), (0x870, 0x8FF),
            (0x2000, 0x206F), (0xFB50, 0xFDFF), (0xFE70, 0xFEFC)
        ) | {0xA0},
    }


def make_font(key, data, wanted):
    font = TTFont(BytesIO(data), recalcTimestamp=False)
    # Pin the fontTools writer even if uharfbuzz is installed on the builder.
    font.cfg["fontTools.ttLib.tables.otBase:USE_HARFBUZZ_REPACKER"] = False
    options = subset.Options(hinting=False, name_IDs=[0, 5, 13, 14],
                             harfbuzz_repacker=False, layout_features=["*"])
    builder = subset.Subsetter(options=options)
    builder.populate(unicodes=wanted)
    builder.subset(font)
    axes = {a.axisTag: a.defaultValue for a in font["fvar"].axes}
    instantiateVariableFont(font, dict(axes, wght=400), inplace=True)
    if "STAT" in font:
        del font["STAT"]
    names = font["name"]
    names.removeNames(nameID=17)  # The original SC variable font calls its default weight Thin.
    family = "Paint Sample " + key.title()
    post = family.replace(" ", "") + "-Regular"
    for name_id, value in {1: family, 2: "Regular", 3: post + "-1", 4: family + " Regular", 6: post}.items():
        names.setName(value, name_id, 3, 1, 0x409)
    buffer = BytesIO()
    font.save(buffer)
    buffer.seek(0)
    result = TTFont(buffer)
    cmap = result.getBestCmap()
    if key == "han":
        missing = "".join(sorted({c for c in HAN_TEXT if ord(c) not in cmap}))
        if missing or 65 in cmap:
            raise ValueError(f"Han coverage mismatch: {missing}")
    if not {"glyf", "GSUB", "GPOS"}.issubset(result.keys()) or "fvar" in result:
        raise ValueError("Expected static outlines and shaping tables")
    print(key, len(cmap), "codepoints,", len(result.getGlyphOrder()), "glyphs,",
          len(buffer.getvalue()), "bytes,", sha256(buffer.getvalue()).hexdigest())
    return buffer.getvalue()


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--install", action="store_true", help="replace the sample TTFs and their licenses")
    args = cli.parse_args()
    if fontTools.__version__ != "4.63.0":
        raise RuntimeError("Use fonttools==4.63.0")
    CACHE.mkdir(exist_ok=True, parents=True)
    chars = repertoire()
    files = {"LICENSE-CLDR.txt": source(
        "LICENSE", CLDR + "/LICENSE", "b4c0ae8ef04f7059f96ce5bbe0467f9fe6f6d81bbe13517701dfeb961fb4d0b6"
    )}
    for key, (family, filename, font_hash, license_hash) in FONTS.items():
        base = f"{GOOGLE}/{family}/"
        data = source(family + ".ttf", base + filename, font_hash)
        files[key + ".ttf"] = make_font(key, data, chars[key])
        license_data = source(family + ".txt", base + "OFL.txt", license_hash)
        files["OFL-" + key + ".txt"] = b"\n".join(line.rstrip() for line in license_data.splitlines()) + b"\n"
    if args.install:
        TARGET.mkdir(exist_ok=True, parents=True)
        for name, data in files.items():
            (TARGET / name).write_bytes(data)
    else:
        for name, data in files.items():
            if (TARGET / name).read_bytes() != data:
                raise ValueError(f"Rebuild mismatch for {name}")


if __name__ == "__main__":
    main()
