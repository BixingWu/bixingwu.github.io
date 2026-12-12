"""Trim the site's variable fonts to the weights it sets: Regular, their default, and heavier.

No text on the site is set lighter than Regular, so whatever in a font serves only those weights is dropped: the
outline deltas, the kerning and spacing deltas, the named instances below the default. Everything else is kept as it
was, so from Regular up the font draws, spaces and kerns exactly as before. Newsreader comes out about a quarter
smaller, Geist about a fifth. assets/fonts/faces.css declares the trimmed range (font-weight: 400 ...).

    pip install fonttools brotli
    python3 tools/trim-fonts.py assets/fonts/newsreader-*.woff2 assets/fonts/geist-*.woff2

Files are rewritten in place; one already trimmed is left alone. Run it again on fresh files from Google Fonts.
"""

import argparse
from pathlib import Path

from fontTools.ttLib import TTFont
import fontTools.varLib.varStore  # noqa: F401 (gives VarStore its prune_regions)


def trim(path):
    font = TTFont(path)
    fvar = font["fvar"]
    tags = [axis.axisTag for axis in fvar.axes]
    if "wght" not in tags:
        return "no weight axis, left alone"
    index = tags.index("wght")
    weight = fvar.axes[index]
    if weight.minValue >= weight.defaultValue:
        return "already starts at its default weight, left alone"

    # A delta whose region peaks below the default weight is zero from the default up.
    for glyph, deltas in font["gvar"].variations.items():
        for delta in deltas:
            start, peak, end = delta.axes.get("wght", (0.0, 0.0, 0.0))
            assert peak >= 0 or end <= 0, f"{glyph}: a region crosses the default weight"
        font["gvar"].variations[glyph] = [d for d in deltas if d.axes.get("wght", (0.0, 0.0, 0.0))[1] >= 0]

    # Kerning and anchors (GDEF), advances (HVAR), vertical and font-wide metrics (VVAR, MVAR): the same rule.
    stores = []
    if "GDEF" in font and getattr(font["GDEF"].table, "VarStore", None):
        stores.append(font["GDEF"].table.VarStore)
    stores += [font[tag].table.VarStore for tag in ("HVAR", "VVAR", "MVAR") if tag in font]
    for store in stores:
        lighter = set()
        for number, region in enumerate(store.VarRegionList.Region):
            axis = region.VarRegionAxis[index]
            assert axis.PeakCoord >= 0 or axis.EndCoord <= 0, "a region crosses the default weight"
            if axis.PeakCoord < 0:
                lighter.add(number)
        for data in store.VarData:
            columns = [column for column, region in enumerate(data.VarRegionIndex) if region not in lighter]
            data.VarRegionIndex = [data.VarRegionIndex[column] for column in columns]
            data.Item = [[row[column] for column in columns] for row in data.Item]
            data.VarRegionCount = len(data.VarRegionIndex)
            data.calculateNumShorts()
        store.prune_regions()

    weight.minValue = weight.defaultValue
    fvar.instances = [instance for instance in fvar.instances if instance.coordinates["wght"] >= weight.defaultValue]
    before = path.stat().st_size
    font.save(path)
    return f"{before:,} -> {path.stat().st_size:,} bytes"


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("fonts", nargs="+", type=Path)
    for path in parser.parse_args().fonts:
        print(f"{path}: {trim(path)}")


if __name__ == "__main__":
    main()
