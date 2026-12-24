"""The guide's pictures, drawings and links agree with each other and the site."""
from __future__ import annotations

import re
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"
PICTURES = WEB / "assets" / "guide"
GUIDE = (WEB / "guide" / "index.html").read_text(encoding="utf-8")


def webp_size(path: Path) -> tuple[int, int]:
    """Width and height from the header of a lossy WebP file."""
    data = path.read_bytes()
    assert data[:4] == b"RIFF" and data[8:16] == b"WEBPVP8 ", path.name
    return int.from_bytes(data[26:28], "little") & 0x3FFF, int.from_bytes(data[28:30], "little") & 0x3FFF


def test_every_picture_is_there_with_its_size_and_none_is_left_over():
    # The size in the page holds the picture's place while it loads, so a
    # wrong one makes the text jump.
    tags = re.findall(r'(?:src|srcset)="/assets/guide/([\w-]+)\.webp" width="(\d+)" height="(\d+)"', GUIDE)
    assert GUIDE.count("/assets/guide/") == len(tags)
    for name, width, height in tags:
        assert webp_size(PICTURES / f"{name}.webp") == (int(width), int(height)), name
    assert {name for name, _, _ in tags} == {path.stem for path in PICTURES.iterdir()}


def test_the_pictures_stay_light_and_wait_for_the_reader():
    assert sum(path.stat().st_size for path in PICTURES.iterdir()) < 900 * 1024
    images = re.findall(r"<img [^>]+>", GUIDE)
    eager = [tag for tag in images if 'loading="lazy"' not in tag]
    assert len(images) == 15 and len(eager) == 2  # the banner and the first map
    for tag in images:
        assert "alt=" in tag, tag


def test_every_chapter_is_in_both_lists_and_every_link_lands():
    chapters = re.findall(r'<h2 id="(\w+)">([^<]+)</h2>', GUIDE)
    assert len(chapters) == 12
    listed = re.findall(r'<a href="#(\w+)">([^<]+)</a>', GUIDE)
    # The column beside the text, the menu on a phone, and one link in the text.
    assert [item for item in listed if item in chapters] == chapters * 2
    for target, _ in listed:
        assert f'id="{target}"' in GUIDE, target


def test_the_numbers_on_a_picture_are_the_numbers_in_its_list():
    blocks = re.findall(r'<div class="pinned">((?:(?!</figure>).)*)</figure>\s*<ol class="keys[^"]*">(.*?)</ol>', GUIDE, re.S)
    assert len(blocks) == 3
    for picture, words in blocks:
        pins = re.findall(r'<span class="pin"[^>]*>(\d)</span>', picture)
        assert pins == [str(n) for n in range(1, words.count("<li>") + 1)]


def test_the_views_chapter_names_the_views_the_menu_offers():
    chapter = GUIDE[GUIDE.index('<h2 id="views">'):GUIDE.index('<h2 id="why">')]
    menu = (WEB / "view-menu.js").read_text(encoding="utf-8")
    names = re.findall(r"<h3>([^<]+)</h3>", chapter)
    assert names == ["Flat map", "Globe", "From your place", "From the station"]
    for name in names:
        assert f"'{name}'" in menu, name


def test_the_moving_station_stays_still_for_those_who_ask():
    css = (WEB / "guide.css").read_text(encoding="utf-8")
    moving = css.index("animation: guide-pass")
    assert css.rindex("@media", 0, moving) == css.index("@media (prefers-reduced-motion: no-preference)")
