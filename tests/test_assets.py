"""The site's own lighter copies of the integration's fonts, pictures and
Moon library, and the headers they go out with."""
from __future__ import annotations

import hashlib
import json
import re
import shutil
import struct
import subprocess
from pathlib import Path

import pytest

from server.main import HSTS, KEEP_A_DAY, REVALIDATE
from server.vendor import WEB, WWW

ROOT = Path(__file__).resolve().parent.parent
ASSETS = WEB / "assets"
SOURCES = json.loads((ROOT / "tools" / "asset_sources.json").read_text(encoding="utf-8"))
FACE = re.compile(
    r"@font-face\s*\{[^}]*?url\('(?P<url>[^']+)'\)[^}]*?font-weight:\s*(?P<weight>\d+)[^}]*?"
    r"unicode-range:\s*(?P<range>[^;]+);",
    re.S,
)
# Drawn in a fallback font today and before: the font has no such glyph.
NOT_IN_THE_FONT = {0x25BE}


def faces() -> list[dict]:
    css = (WEB / "site.css").read_text(encoding="utf-8")
    return [match.groupdict() for match in FACE.finditer(css)]


def spans(text: str) -> list[tuple[int, int]]:
    out = []
    for part in text.split(","):
        low, _, high = part.strip().removeprefix("U+").partition("-")
        out.append((int(low, 16), int(high or low, 16)))
    return out


def covers(ranges: list[tuple[int, int]], code: int) -> bool:
    return any(low <= code <= high for low, high in ranges)


def test_every_copy_was_made_from_the_file_the_engine_ships_now():
    # Moving to a newer engine can change a font, a picture or the Moon
    # library. The copies would then be stale, and this says to run
    # tools/build_assets.py (and, for the library, to fetch the matching
    # minified build first).
    assert set(SOURCES) >= {
        "fonts/RobotoCondensed-Regular.latin.woff2", "fonts/RobotoCondensed-Bold.latin.woff2",
        "images/moon_128.png", "images/iss_tiny.png", "astronomy.browser.min.js",
    }
    for copy, record in SOURCES.items():
        original = WWW / record["made_from"]
        data = original.read_bytes()
        if original.suffix == ".js":
            data = data.replace(b"\r\n", b"\n")
        assert hashlib.sha256(data).hexdigest() == record["sha256"], f"{copy} is stale: {record['made_from']} changed"
    for copy in ("fonts/RobotoCondensed-Regular.latin.woff2", "fonts/RobotoCondensed-Regular.more.woff2",
                 "fonts/RobotoCondensed-Bold.latin.woff2", "fonts/RobotoCondensed-Bold.more.woff2",
                 "images/moon_128.png", "images/iss_tiny.png", "astronomy.browser.min.js"):
        assert (ASSETS / copy).is_file(), copy


def test_the_pages_use_the_lighter_copies():
    index = (WEB / "index.html").read_text(encoding="utf-8")
    assert '<script src="/assets/astronomy.browser.min.js" defer></script>' in index
    assert "/vendor/astronomy.browser.js" not in index
    script = (WEB / "map.js").read_text(encoding="utf-8")
    assert "'/assets/images/moon_128.png'" in script
    assert "'/assets/images/iss_tiny.png'" in script
    # The station icon is also the tab icon of every page, and is fetched early.
    for page in ("index.html", "guide/index.html", "privacy/index.html"):
        text = (WEB / page).read_text(encoding="utf-8")
        assert '<link rel="icon" href="/assets/images/iss_tiny.png" />' in text, page
        assert "/vendor/images/iss_tiny.png" not in text, page
    assert '<link rel="preload" href="/assets/images/iss_tiny.png" as="image">' in index
    css = (WEB / "site.css").read_text(encoding="utf-8")
    assert "/vendor/fonts/" not in css and ".ttf" not in css
    found = {(face["url"], face["weight"]) for face in faces()}
    assert found == {
        ("/assets/fonts/RobotoCondensed-Regular.latin.woff2", "400"),
        ("/assets/fonts/RobotoCondensed-Regular.more.woff2", "400"),
        ("/assets/fonts/RobotoCondensed-Bold.latin.woff2", "700"),
        ("/assets/fonts/RobotoCondensed-Bold.more.woff2", "700"),
    }


def test_the_two_halves_of_a_font_never_claim_the_same_character():
    # A character both files claim is drawn from the later one, so the large
    # file would be fetched on every visit and the split would save nothing.
    by_url = {face["url"]: spans(face["range"]) for face in faces()}
    for weight in ("Regular", "Bold"):
        latin = by_url[f"/assets/fonts/RobotoCondensed-{weight}.latin.woff2"]
        more = by_url[f"/assets/fonts/RobotoCondensed-{weight}.more.woff2"]
        for low, high in more:
            for code in range(low, high + 1):
                assert not covers(latin, code), f"{weight}: U+{code:04X} is in both files"
        assert covers(latin, ord("A")) and covers(latin, 0x00B0) and covers(latin, 0x2026)
        assert covers(more, 0x0142) and covers(more, 0x0416)  # Polish l with stroke, Cyrillic Zhe


def test_the_sites_own_text_needs_only_the_small_font_file():
    # A symbol added to a page from outside the Latin file would make every
    # visitor fetch the large one. Place names are the only text expected to.
    latin = spans(next(face["range"] for face in faces() if face["url"].endswith("Regular.latin.woff2")))
    files = [path for path in WEB.rglob("*") if path.suffix in (".html", ".js", ".css") and ASSETS not in path.parents]
    files.append(WWW / "iss-track-shared.js")
    assert len(files) > 6
    for path in files:
        for char in set(path.read_text(encoding="utf-8")):
            code = ord(char)
            if code > 0x7F and code not in NOT_IN_THE_FONT:
                assert covers(latin, code), f"{path.name}: U+{code:04X} is outside the Latin font file"


def test_the_copies_are_as_small_as_promised():
    def size(name: str) -> int:
        return (ASSETS / name).stat().st_size

    for weight in ("Regular", "Bold"):
        assert size(f"fonts/RobotoCondensed-{weight}.latin.woff2") < 30_000
        assert (ASSETS / f"fonts/RobotoCondensed-{weight}.latin.woff2").read_bytes()[:4] == b"wOF2"
        assert (ASSETS / f"fonts/RobotoCondensed-{weight}.more.woff2").read_bytes()[:4] == b"wOF2"
    full = (WWW / "astronomy.browser.js").stat().st_size
    assert size("astronomy.browser.min.js") < full / 3
    moon = (ASSETS / "images/moon_128.png").read_bytes()
    assert moon[:8] == b"\x89PNG\r\n\x1a\n"
    assert struct.unpack(">II", moon[16:24]) == (128, 128)
    assert len(moon) < 10_000
    # The station icon keeps its size and shape, in fewer colors.
    icon = (ASSETS / "images/iss_tiny.png").read_bytes()
    original = (WWW / "images" / "iss_tiny.png").read_bytes()
    assert icon[:8] == b"\x89PNG\r\n\x1a\n"
    assert icon[16:24] == original[16:24]
    assert len(icon) < len(original) / 4


def test_the_minified_moon_library_gives_the_same_numbers():
    node = shutil.which("node")
    if node is None:
        pytest.skip("node is not installed")
    script = """
        const full = require(process.argv[1]);
        const min = require(process.argv[2]);
        const start = Date.UTC(2026, 0, 1);
        for (let i = 0; i < 400; i++) {
          const date = new Date(start + i * 91 * 3600 * 1000 + i * 977);
          const a = full.Equator('Moon', date, new full.Observer(0, 0, 0), true, true);
          const b = min.Equator('Moon', date, new min.Observer(0, 0, 0), true, true);
          const same = a.ra === b.ra && a.dec === b.dec && full.SiderealTime(date) === min.SiderealTime(date);
          if (!same) { console.log('different at ' + date.toISOString()); process.exit(1); }
        }
        console.log('same');
    """
    done = subprocess.run(
        [node, "-e", script, str(WWW / "astronomy.browser.js"), str(ASSETS / "astronomy.browser.min.js")],
        capture_output=True, text=True, timeout=60,
    )
    assert done.returncode == 0, done.stdout + done.stderr
    assert done.stdout.strip() == "same"


def test_fonts_go_out_as_fonts_and_are_kept_for_a_day(client):
    for path in ("/assets/fonts/RobotoCondensed-Regular.latin.woff2", "/assets/fonts/RobotoCondensed-Bold.more.woff2"):
        reply = client.get(path)
        assert reply.status_code == 200, path
        assert reply.headers["content-type"] == "font/woff2", path
        assert reply.headers["cache-control"] == KEEP_A_DAY, path
    # The integration's own font files used to go out as "application/octet-stream".
    assert client.get("/vendor/fonts/RobotoCondensed-Regular.ttf").headers["content-type"] == "font/ttf"
    icon = client.get("/assets/images/iss_tiny.png")
    assert icon.headers["content-type"] == "image/png"
    assert icon.headers["cache-control"] == KEEP_A_DAY
    moon = client.get("/assets/images/moon_128.png")
    assert moon.headers["content-type"] == "image/png"
    assert moon.headers["cache-control"] == KEEP_A_DAY
    library = client.get("/assets/astronomy.browser.min.js")
    assert library.status_code == 200
    assert library.headers["cache-control"] == REVALIDATE
    assert library.headers["content-type"].startswith(("text/javascript", "application/javascript"))


def test_https_is_asked_for_only_behind_a_proxy(client):
    assert "strict-transport-security" not in client.get("/").headers
    client.app.state.trust_proxy = True
    for path in ("/", "/api/health", "/assets/images/moon_128.png", "/guide"):
        assert client.get(path, follow_redirects=False).headers["strict-transport-security"] == HSTS, path
    # This host only, and no promise to browser makers that cannot be taken back.
    assert HSTS == "max-age=31536000"
