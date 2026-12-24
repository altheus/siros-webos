"""Make public/fonts/fitted: Inter drawn for one pixel size, with strokes, heights and widths on whole pixels.

The TV's browser places letters at fractions of a pixel and turns hinting off, so Inter's upright strokes
smear over two or three grey columns. Here FreeType's autohinter does the fitting beforehand and the fitted
outlines are kept as the font. Kerning is rounded to pixels; `tnum` is kept.

fit-fonts.py <Inter .otf> <px> <weight> <out.ttf>   (needs fonttools and freetype-py)"""
import sys
import freetype as ft
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

src, px, weight, out = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
family = f"Siros {px}"
CHARS = [*range(0x20, 0x7F), *range(0xA0, 0x180), 0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026, 0x2212,
         *range(0x370, 0x400), *range(0x400, 0x460), 0x2039, 0x203A, 0x20AC, *range(0x2190, 0x2194), 0x25B6, 0x25C9, 0x2605, 0x2713]
old = TTFont(src)
cmap, upem = old.getBestCmap(), old["head"].unitsPerEm
face = ft.Face(src)
face.set_pixel_sizes(0, px)
glyphs, metrics, names, order = {}, {}, {}, [".notdef"]
glyphs[".notdef"], metrics[".notdef"] = TTGlyphPen(None).glyph(), (px * 32, 0)

def lookups(tag, feature):
    table = old[tag].table
    ids = sorted({i for r in table.FeatureList.FeatureRecord if r.FeatureTag == feature for i in r.Feature.LookupListIndex})
    for i in ids:
        yield [getattr(sub, "ExtSubTable", sub) for sub in table.LookupList.Lookup[i].SubTable]


tnum = {}
for subs in lookups("GSUB", "tnum"):
    for sub in subs:
        tnum.update(getattr(sub, "mapping", {}))
WANTED = [(cmap[c], f"u{c:04X}", c) for c in CHARS if c in cmap]
WANTED += [(tnum[g], f"{name}.tnum", None) for g, name, c in WANTED if c < 0x7F and g in tnum]
for source, name, c in WANTED:
    face.load_glyph(old.getGlyphID(source), ft.FT_LOAD_NO_BITMAP | ft.FT_LOAD_FORCE_AUTOHINT | ft.FT_LOAD_TARGET_NORMAL)
    pen = TTGlyphPen(None)
    q = Cu2QuPen(pen, 1.0, reverse_direction=True)
    o = face.glyph.outline
    state = {"open": False}
    def move(a, _):
        if state["open"]: q.closePath()
        state["open"] = True; q.moveTo((a.x, a.y))
    o.decompose(None, move_to=move, line_to=lambda a, _: q.lineTo((a.x, a.y)),
                conic_to=lambda a, b, _: q.qCurveTo((a.x, a.y), (b.x, b.y)),
                cubic_to=lambda a, b, d, _: q.curveTo((a.x, a.y), (b.x, b.y), (d.x, d.y)))
    if state["open"]: q.closePath()
    g = pen.glyph()
    glyphs[name] = g
    if c is not None: names[c] = name
    order.append(name)
    metrics[name] = (round(face.glyph.advance.x / 64) * 64, 0)
fb = FontBuilder(px * 64, isTTF=True)
fb.setupGlyphOrder(order)
fb.setupCharacterMap(names)
fb.setupGlyf(glyphs)
fb.setupHorizontalMetrics({n: (a, getattr(glyphs[n], "xMin", 0) or 0) for n, (a, _) in metrics.items()})
k, h = px * 64 / upem, old["hhea"]
asc, desc = round(h.ascent * k), round(h.descent * k)
fb.setupHorizontalHeader(ascent=asc, descent=desc)
fb.setupNameTable({"familyName": family, "styleName": f"{px}-{weight}"})
fb.setupOS2(sTypoAscender=asc, sTypoDescender=desc, usWinAscent=asc, usWinDescent=-desc, usWeightClass=weight)
fb.setupPost()


def kern(a, b):
    for subs in lookups("GPOS", "kern"):
        for sub in subs:
            if a not in sub.Coverage.glyphs:
                continue
            if sub.Format == 1:
                for r in sub.PairSet[sub.Coverage.glyphs.index(a)].PairValueRecord:
                    if r.SecondGlyph == b:
                        return getattr(r.Value1, "XAdvance", 0) or 0
            else:
                v = sub.Class1Record[sub.ClassDef1.classDefs.get(a, 0)].Class2Record[sub.ClassDef2.classDefs.get(b, 0)].Value1
                return getattr(v, "XAdvance", 0) or 0
    return 0


plain = [(g, n) for g, n, c in WANTED if c is not None and c < 0x7F or c in (0x2019, 0x2026)]
pairs = [(m, n, round(kern(a, b) * px / upem) * 64) for a, m in plain for b, n in plain]
fea = "feature kern {\n" + "".join(f"pos {m} {n} {v};\n" for m, n, v in pairs if v) + "} kern;\n"
fea += "feature tnum {\n" + "".join(f"sub {n[:-5]} by {n};\n" for _, n, c in WANTED if c is None) + "} tnum;\n"
addOpenTypeFeaturesFromString(fb.font, fea)
fb.save(out)
print(out, len(names), "characters,", sum(1 for *_, v in pairs if v), "kerning pairs,", len(tnum) and sum(c is None for *_, c in WANTED), "tnum")
