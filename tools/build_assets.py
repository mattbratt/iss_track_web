"""Build the site's own lighter copies of a few of the integration's files.

The integration's fonts, pictures and Moon library are served to a Home
Assistant dashboard on a home network, where size does not matter. On the
public site every visitor downloads them, so the site carries smaller copies
in web/assets and leaves the originals alone:

- the two fonts as WOFF2, each split into the Latin letters nearly every
  visitor needs and a second file with the rest of the font, which a browser
  fetches only when a page shows a character from it;
- the Moon picture at the 128 pixels its name promises (the original is 400);
- the station icon in 256 colors;
- the author's own minified build of the Moon library, which is not made
  here: see MOON_LIBRARY below.

Nothing here changes what a page shows. Run it again after moving to a newer
engine, when tests/test_assets.py says a source file has changed:

    pip install fonttools brotli pillow
    python tools/build_assets.py

It prints the unicode-range lines for web/site.css and rewrites
tools/asset_sources.json, the record of which originals the copies were made
from.
"""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WWW = ROOT / "vendor" / "iss_track" / "custom_components" / "iss_track" / "www"
ASSETS = ROOT / "web" / "assets"

FONTS = ("RobotoCondensed-Regular", "RobotoCondensed-Bold")

# The Latin range web fonts are commonly split on: Basic Latin, Latin-1, and
# the punctuation, arrows and symbols English text uses.
LATIN = (
    (0x0000, 0x00FF), (0x0131, 0x0131), (0x0152, 0x0153), (0x02BB, 0x02BC), (0x02C6, 0x02C6),
    (0x02DA, 0x02DA), (0x02DC, 0x02DC), (0x0304, 0x0304), (0x0308, 0x0308), (0x0329, 0x0329),
    (0x2000, 0x206F), (0x20AC, 0x20AC), (0x2122, 0x2122), (0x2191, 0x2191), (0x2193, 0x2193),
    (0x2212, 0x2212), (0x2215, 0x2215), (0xFEFF, 0xFEFF), (0xFFFD, 0xFFFD),
)

# The Moon library is the author's minified build of the very file the
# integration ships. It is fetched by hand from the author's repository at
# the commit named here, and tests/test_assets.py holds the integration's
# full build to the checksum recorded beside it.
MOON_LIBRARY = "astronomy.browser.min.js"
MOON_LIBRARY_FROM = (
    "https://raw.githubusercontent.com/cosinekitty/astronomy/"
    "826e26ff3a6dc03ee46658b1138fef582d96c5d9/source/js/astronomy.browser.min.js"
)

MOON_PIXELS = 128
ICON_COLORS = 256


def in_latin(code: int) -> bool:
    return any(low <= code <= high for low, high in LATIN)


def ranges(codes: list[int], *, avoid=lambda code: False, bridge: int = 16) -> list[tuple[int, int]]:
    """Sorted code points as ranges. A short gap is bridged, to keep the list
    brief, unless a code point to avoid lies in it."""
    out: list[tuple[int, int]] = []
    for code in sorted(codes):
        if out:
            low, high = out[-1]
            gap = range(high + 1, code)
            if len(gap) <= bridge and not any(avoid(between) for between in gap):
                out[-1] = (low, code)
                continue
        out.append((code, code))
    return out


def css_range(spans) -> str:
    return ", ".join(
        f"U+{low:04X}" if low == high else f"U+{low:04X}-{high:04X}" for low, high in spans
    )


def checksum(path: Path, *, text: bool = False) -> str:
    data = path.read_bytes()
    if text:
        data = data.replace(b"\r\n", b"\n")  # a Windows checkout's line endings
    return hashlib.sha256(data).hexdigest()


def build_fonts() -> dict:
    from fontTools import subset
    from fontTools.ttLib import TTFont

    out = ASSETS / "fonts"
    out.mkdir(parents=True, exist_ok=True)
    report = {}
    for name in FONTS:
        source = WWW / "fonts" / f"{name}.ttf"
        have = sorted(TTFont(source).getBestCmap())
        parts = {
            "latin": [code for code in have if in_latin(code)],
            "more": [code for code in have if not in_latin(code)],
        }
        for part, codes in parts.items():
            options = subset.Options()
            options.flavor = "woff2"
            options.layout_features = ["*"]
            options.notdef_outline = True
            font = subset.load_font(str(source), options)
            subsetter = subset.Subsetter(options)
            subsetter.populate(unicodes=codes)
            subsetter.subset(font)
            target = out / f"{name}.{part}.woff2"
            subset.save_font(font, str(target), options)
            report[target.name] = (len(codes), target.stat().st_size)
        report[f"{name} more range"] = css_range(ranges(parts["more"], avoid=in_latin))
    report["latin range"] = css_range(LATIN)
    return report


def build_pictures() -> dict:
    from PIL import Image

    out = ASSETS / "images"
    out.mkdir(parents=True, exist_ok=True)
    report = {}

    moon = Image.open(WWW / "images" / "moon_128.png").convert("RGBA")
    moon = moon.resize((MOON_PIXELS, MOON_PIXELS), Image.Resampling.LANCZOS)
    moon = moon.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    moon.save(out / "moon_128.png", optimize=True)
    report["moon_128.png"] = (out / "moon_128.png").stat().st_size

    icon = Image.open(WWW / "images" / "iss_tiny.png").convert("RGBA")
    icon = icon.quantize(colors=ICON_COLORS, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    icon.save(out / "iss_tiny.png", optimize=True)
    report["iss_tiny.png"] = (out / "iss_tiny.png").stat().st_size
    return report


def record_sources() -> None:
    """Which originals the copies were made from. The tests hold the
    integration's files to these, so a newer engine that changes one fails a
    test until this script has been run again."""
    made_from = {
        "fonts/RobotoCondensed-Regular.latin.woff2": ("fonts/RobotoCondensed-Regular.ttf", False),
        "fonts/RobotoCondensed-Regular.more.woff2": ("fonts/RobotoCondensed-Regular.ttf", False),
        "fonts/RobotoCondensed-Bold.latin.woff2": ("fonts/RobotoCondensed-Bold.ttf", False),
        "fonts/RobotoCondensed-Bold.more.woff2": ("fonts/RobotoCondensed-Bold.ttf", False),
        "images/moon_128.png": ("images/moon_128.png", False),
        "images/iss_tiny.png": ("images/iss_tiny.png", False),
        MOON_LIBRARY: ("astronomy.browser.js", True),
    }
    record = {
        copy: {"made_from": original, "sha256": checksum(WWW / original, text=text)}
        for copy, (original, text) in made_from.items()
    }
    record[MOON_LIBRARY]["fetched_from"] = MOON_LIBRARY_FROM
    (ROOT / "tools" / "asset_sources.json").write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8", newline="\n")


def main() -> int:
    if not (ASSETS / MOON_LIBRARY).exists():
        print(f"web/assets/{MOON_LIBRARY} is missing. Fetch it from:\n  {MOON_LIBRARY_FROM}")
        return 1
    for name, value in {**build_fonts(), **build_pictures()}.items():
        print(f"{name}: {value}")
    record_sources()
    return 0


if __name__ == "__main__":
    sys.exit(main())
