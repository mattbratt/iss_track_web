"""The map's views and NASA's pictures: the geometry held to the same quantities
worked out another way, the tiles that must be there, and how they go out."""
from __future__ import annotations

import json
import math
import random
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from server.main import KEEP_A_YEAR, REVALIDATE
from server.vendor import WEB

ROOT = Path(__file__).resolve().parent.parent
EARTH_KM = 6371
ALTITUDE = 420
KINDS = ("flat", "globe", "place", "station")


def read(path: str) -> str:
    return (ROOT / path).read_text(encoding="utf-8")


def constant(text: str, name: str) -> str:
    return re.search(rf"^(?:export )?(?:const )?{name} = (.+?);?$", text, re.M).group(1)


BUILDER = read("tools/build_earth.py")
SCRIPT = read("web/earth.js")
EDITION = json.loads(constant(BUILDER, "EDITION"))
TOP = json.loads(constant(BUILDER, "TOP"))
TILES = WEB / "assets" / "earth" / EDITION


@pytest.fixture(scope="module")
def node(tmp_path_factory):
    """Run a few lines against web/views.js (as V) and web/earth.js (as E)."""
    if shutil.which("node") is None:
        pytest.skip("node is not installed")
    folder = tmp_path_factory.mktemp("views")
    (folder / "views.mjs").write_text(read("web/views.js"), encoding="utf-8")
    (folder / "earth.mjs").write_text(SCRIPT.replace("'/views.js'", "'./views.mjs'"), encoding="utf-8")

    def run(code: str, given=None):
        (folder / "run.mjs").write_text(
            "import * as V from './views.mjs';\nimport * as E from './earth.mjs';\n"
            "import { readFileSync } from 'node:fs';\n"
            "const given = JSON.parse(readFileSync(0, 'utf8'));\n"
            f"console.log(JSON.stringify((() => {{{code}}})()));\n", encoding="utf-8")
        done = subprocess.run(["node", "run.mjs"], cwd=folder, input=json.dumps(given),
                              capture_output=True, text=True, timeout=60)
        assert done.returncode == 0, done.stderr
        return json.loads(done.stdout)

    return run


def scattered(count: int, seed: int) -> list[tuple[float, float]]:
    """Places spread evenly over the Earth, the same ones every time."""
    pick = random.Random(seed)
    return [(math.degrees(math.asin(pick.uniform(-1, 1))), pick.uniform(-180, 180)) for _ in range(count)]


def distance(a, b) -> float:
    """The angle between two places, by the haversine formula."""
    (la, lo), (lb, ob) = [(math.radians(x), math.radians(y)) for x, y in (a, b)]
    h = math.sin((lb - la) / 2) ** 2 + math.cos(la) * math.cos(lb) * math.sin((ob - lo) / 2) ** 2
    return 2 * math.asin(min(1, math.sqrt(h)))


def bearing(a, b) -> float:
    (la, lo), (lb, ob) = [(math.radians(x), math.radians(y)) for x, y in (a, b)]
    return math.atan2(math.sin(ob - lo) * math.cos(lb),
                      math.cos(la) * math.sin(lb) - math.sin(la) * math.cos(lb) * math.cos(ob - lo))


CENTERS = [(0, 0), (28.39, -80.61), (-51.6, 179.5), (70, -178), (-33, 151)]


def test_each_view_puts_places_where_geometry_says(node):
    places = scattered(400, 1)
    drawn = node("""
        return given.centers.map(([lat, lon]) => Object.fromEntries(['globe', 'place', 'station'].map((kind) => {
          const view = V.makeView({ kind, width: 1000, height: 600, center: { lat, lon }, altKm: given.altitude });
          return [kind, { radius: view.radius, points: given.places.map(([a, o]) => {
            const p = view.project(a, o);
            return [p.x - view.cx, view.cy - p.y, p.on];
          }) }];
        })));""", {"centers": CENTERS, "places": places, "altitude": ALTITUDE})
    rise = 1 + ALTITUDE / EARTH_KM
    horizon = math.acos(1 / rise)
    widest = math.asin(1 / rise)  # half the angle the Earth fills, seen from the station
    checked = {kind: 0 for kind in ("globe", "place", "station")}
    for center, views in zip(CENTERS, drawn):
        for kind, view in views.items():
            limit = {"globe": math.pi / 2, "place": math.pi / 4, "station": horizon}[kind]
            for place, (east, north, on) in zip(places, view["points"]):
                away = distance(center, place)
                if abs(away - limit) < 1e-6:
                    continue
                assert on == (away < limit), (kind, center, place)
                if not on or away < 1e-6:
                    continue
                if kind == "globe":        # seen from very far away
                    out = math.sin(away)
                elif kind == "place":      # a ruler laid from the center
                    out = away / (math.pi / 4)
                else:                      # the angle off straight down, from the triangle
                    out = math.tan(math.atan2(math.sin(away), rise - math.cos(away))) / math.tan(widest)
                turn = bearing(center, place)
                assert east == pytest.approx(out * math.sin(turn) * view["radius"], abs=1e-6)
                assert north == pytest.approx(out * math.cos(turn) * view["radius"], abs=1e-6)
                checked[kind] += 1
    assert min(checked.values()) > 20, checked


def test_the_orbit_is_drawn_above_the_globe_and_hidden_behind_it(node):
    result = node("""
        const view = V.makeView({ kind: 'globe', width: 600, height: 600, center: { lat: 0, lon: 0 }, altKm: 420 });
        const at = (lon) => { const p = view.project(0, lon, view.rise); return [(p.x - view.cx) / view.radius, p.on]; };
        return { rise: view.rise, edge: at(90), behind: at(180), peeking: at(100), hidden: at(130) };""")
    assert result["edge"][0] == pytest.approx(result["rise"])
    assert [result[name][1] for name in ("edge", "behind", "peeking", "hidden")] == [True, False, True, False]


def test_a_ring_is_the_same_distance_all_the_way_around(node):
    for center in CENTERS:
        ring = node("return V.circle(given[0], given[1], 0.2);", center)
        assert all(distance(center, (p["lat"], p["lon"])) == pytest.approx(0.2, abs=1e-9) for p in ring)
        assert all(-180 <= p["lon"] <= 180 for p in ring)


def test_no_tile_in_view_is_ever_missed(node):
    # Every spot a view shows lies on a tile the page will ask for.
    missed = node("""
        const missed = [];
        for (const [lat, lon] of given.centers) for (const kind of ['flat', 'globe', 'place', 'station']) {
          const view = V.makeView({ kind, width: 1000, height: 600, center: { lat, lon }, altKm: 420 });
          for (let level = 0; level <= 4; level++) {
            const have = new Set(V.tilesInView(view, level).map((t) => `${t.column}_${t.row}`));
            const across = 2 << level;
            for (const [a, o] of given.places) {
              if (!view.project(a, o).on) continue;
              const tile = `${Math.min(across - 1, Math.floor((o + 180) / 360 * across))}_${Math.floor((90 - a) / 360 * across)}`;
              if (!have.has(tile)) missed.push([kind, level, lat, lon, a, o]);
            }
          }
        }
        return missed;""", {"centers": CENTERS, "places": scattered(3000, 2)})
    assert missed == []


def test_the_pictures_are_as_sharp_as_the_screen(node):
    base = int(constant(BUILDER, "BASE"))
    widest = base << TOP["day"]
    screens = [(1000, 600, 1), (1000, 600, 2), (390, 484, 3), (1920, 1010, 1), (2560, 1370, 1), (3840, 2090, 1)]
    plans = node("""
        const sun = { lat: -23.4, lon: 40 };
        return given.map(([width, height, ratio]) => Object.fromEntries(V.VIEW_KINDS.map((kind) => {
          const view = V.makeView({ kind, width, height: kind === 'flat' ? width / 2 : height, center: { lat: 20, lon: -60 }, altKm: 420 });
          const { levels, wanted } = E.plan(view, ratio, sun);
          return [kind, { needed: view.around * ratio, levels, tiles: wanted.length }];
        })));""", screens)
    for screen, plan in zip(screens, plans):
        for kind in KINDS:
            for chosen in plan[kind]["levels"].values():
                width = base << chosen
                assert width >= min(plan[kind]["needed"], widest), (screen, kind)
                # and no heavier than it has to be
                assert chosen == 0 or width / 2 < plan[kind]["needed"], (screen, kind)
            assert plan[kind]["tiles"] <= 152, (screen, kind)
    # An ordinary screen opens on the smallest pictures.
    assert plans[0]["flat"] == {"needed": 1000, "levels": {"day": 0, "night": 0}, "tiles": 4}


def test_a_screen_too_large_for_memory_gets_fewer_tiles_not_none(node):
    result = node("""
        const view = V.makeView({ kind: 'flat', width: 9000, height: 4500 });
        const p = E.plan(view, 2, { lat: 0, lon: 0 });
        return { tiles: p.wanted.length, levels: p.levels };""")
    assert 0 < result["tiles"] <= 152


def test_day_tiles_are_fetched_for_the_day_side_and_night_tiles_for_the_night(node):
    result = node("""
        const view = V.makeView({ kind: 'flat', width: 2700, height: 1350 });
        const sun = { lat: 0, lon: 0 };
        // Along the equator: near a pole every tile has some of both.
        const spots = (set) => E.tilesNeeded(view, set, 3, sun).filter((t) => t.box.south === 0)
          .map((t) => (t.box.west + t.box.east) / 2);
        return { day: spots('day').map(Math.abs), night: spots('night').map(Math.abs),
                 noSun: [E.tilesNeeded(view, 'day', 1, null).length, E.tilesNeeded(view, 'night', 1, null).length] };""")
    assert max(result["day"]) < 180 - 45 and min(result["night"]) > 45
    # A little of both along the edge, where one fades into the other.
    assert max(result["day"]) > 90 > min(result["night"])
    assert result["noSun"] == [8, 0]


def test_the_page_and_the_builder_agree_about_the_tiles():
    assert constant(SCRIPT, "EDITION") == f"'{EDITION}'"
    assert dict(re.findall(r"(\w+): (\d+)", constant(SCRIPT, "TOP"))) == {name: str(top) for name, top in TOP.items()}
    for name in ("BASE", "TILE", "GUTTER"):
        assert constant(SCRIPT, name) == constant(BUILDER, name), name
    plain = read("web/plain-earth.js")
    assert f"const TILE = {constant(BUILDER, 'TILE')}, GUTTER = {constant(BUILDER, 'GUTTER')};" in plain
    index = read("web/index.html")
    early = re.findall(r'<link rel="preload" href="(/assets/earth/[^"]+)" as="image">', index)
    assert early == [f"/assets/earth/{EDITION}/{name}/0/{column}_0.webp" for name in ("day", "night") for column in (0, 1)]


def test_every_tile_is_there_and_the_right_size():
    side = int(constant(BUILDER, "TILE")) + 2 * int(constant(BUILDER, "GUTTER"))
    expected = {f"{name}/{level}/{column}_{row}.webp" for name, top in TOP.items() for level in range(top + 1)
                for row in range(1 << level) for column in range(2 << level)}
    found = {path.relative_to(TILES).as_posix() for path in TILES.rglob("*") if path.is_file()}
    assert found == expected
    assert [path.name for path in TILES.parent.iterdir()] == [EDITION]
    for name in expected:
        with (TILES / name).open("rb") as file:
            head = file.read(30)
        assert head[:4] == b"RIFF" and head[8:16] == b"WEBPVP8 ", name
        size = tuple(int.from_bytes(head[at:at + 2], "little") & 0x3FFF for at in (26, 28))
        assert size == (side, side), name


def test_a_first_visit_stays_light():
    first = [TILES / name / "0" / f"{column}_0.webp" for name in TOP for column in (0, 1)]
    assert sum(path.stat().st_size for path in first) < 300_000


def test_tiles_are_kept_for_a_year_and_a_missing_one_is_not(client):
    reply = client.get(f"/assets/earth/{EDITION}/day/0/0_0.webp")
    assert reply.status_code == 200
    assert reply.headers["content-type"] == "image/webp"
    assert reply.headers["cache-control"] == KEEP_A_YEAR
    missing = client.get(f"/assets/earth/{EDITION}/day/0/9_9.webp")
    assert missing.status_code == 404
    assert missing.headers["cache-control"] == REVALIDATE


def test_the_map_has_its_four_views_and_starts_flat(client):
    page = client.get("/").text
    box = page[page.index('<div id="map-box">'):page.index('<div id="iss-tooltip"')]
    for part in ("earthPicture", "earthCanvas", "view-button", "view-menu", "follow", "map-caption"):
        assert f'id="{part}"' in box, part
    assert 'title="MAP VIEW: choose how the Earth is drawn. Saved in this browser."' in box
    menu = read("web/view-menu.js")
    assert re.findall(r"^  (\w+): \{$", menu, re.M) == list(KINDS)
    assert "VIEW_KINDS = ['flat', 'globe', 'place', 'station'];" in read("web/views.js")
    app = read("web/app.js")
    assert "remember.get(KEYS.view, 'flat')" in app
    for path in ("/views.js", "/earth.js", "/plain-earth.js", "/view-menu.js"):
        reply = client.get(path)
        assert reply.status_code == 200 and reply.headers["cache-control"] == REVALIDATE, path


def test_the_pictures_are_credited_to_nasa_and_the_old_ones_are_gone():
    for path in ("web/index.html", "web/guide/index.html", "README.md"):
        text = read(path)
        assert "NASA Earth Observatory" in text, path
        assert "https://science.nasa.gov/earth/earth-observatory/" in text, path
    for path in sorted(WEB.rglob("*")):
        if path.suffix in (".html", ".js", ".css"):
            text = path.read_text(encoding="utf-8")
            assert "mapday" not in text and "mapnight" not in text, path.name


def test_the_builder_says_how_to_use_it():
    done = subprocess.run([sys.executable, "-c", "import ast,sys;ast.parse(open(sys.argv[1],encoding='utf-8').read())",
                           str(ROOT / "tools" / "build_earth.py")], capture_output=True, text=True, timeout=30)
    assert done.returncode == 0, done.stderr
    assert "python tools/build_earth.py <folder>" in BUILDER
