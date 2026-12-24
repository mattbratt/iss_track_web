"""Cut NASA's pictures of the Earth into the tiles the map draws.

The map shows the Earth four ways, on anything from a phone to a large screen,
and one picture sharp enough for all of them would be tens of megabytes for
every visitor. So the pictures are cut into small tiles at several sizes, and a
page fetches only the tiles in view, at a size at least as sharp as its screen.

The originals are not in this repository. They are NASA's, free to use with
credit, and their addresses are in SOURCES below:

- day: Blue Marble Next Generation with topography and bathymetry, December;
- night: Black Marble 2016, the lights of towns and cities.

Download both into one folder and run

    pip install numpy pillow
    python tools/build_earth.py <folder>

It writes web/assets/earth/<EDITION>/<set>/<level>/<column>_<row>.webp and
prints what each level weighs. Browsers keep a tile for a year, so a change to
the pictures or to anything here needs a new EDITION, in this file and in
web/earth.js.

Level 0 is 1350 pixels around the Earth and each level after it is twice as
wide. A tile is TILE pixels square, with GUTTER more on every side taken from
its neighbors, so that a graphics chip blending pixels near an edge finds the
right ones there and no seam shows.
"""
from __future__ import annotations

import shutil
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
EDITION = "1"
OUT = ROOT / "web" / "assets" / "earth" / EDITION

NASA = "https://assets.science.nasa.gov/content/dam/science/esd/eo/images/"
SOURCES = {
    "day": NASA + "bmng/bmng-topography-bathymetry/december/world.topo.bathy.200412.3x21600x10800.jpg",
    "night": NASA + "imagerecords/144000/144898/BlackMarble_2016_3km.jpg",
}
# The widest level of each set: the first at least as wide as its original, so
# that no detail in the original is lost.
TOP = {"day": 4, "night": 4}

BASE = 1350
TILE = 675
GUTTER = 8
QUALITY = 90

# NASA's daytime land is dark on a screen. It is lifted before the tiles are
# compressed, while every shade is still there; oceans are left alone.
LIFT_POWER = 0.68
LIFT_SCALE = 1.04


def brighten_land(rows: np.ndarray) -> np.ndarray:
    """The rows with their land lifted. Land is where red or green outweighs
    blue; the change is eased in, so coasts keep their shape."""
    color = rows.astype(np.float32) / 255
    land = np.maximum(color[..., 0], color[..., 1]) - 0.8 * color[..., 2]
    ease = np.clip((land + 0.01) / 0.07, 0, 1)
    ease = (ease * ease * (3 - 2 * ease))[..., None]
    lifted = np.minimum(color ** LIFT_POWER * LIFT_SCALE, 1)
    return np.rint((color + (lifted - color) * ease) * 255).astype(np.uint8)


def in_bands(picture: np.ndarray, change, rows: int = 300) -> np.ndarray:
    """Apply a change to a large picture a band of rows at a time."""
    out = np.empty_like(picture)

    def band(top: int) -> None:
        out[top:top + rows] = change(picture[top:top + rows])

    with ThreadPoolExecutor(6) as pool:
        list(pool.map(band, range(0, picture.shape[0], rows)))
    return out


def with_gutter(level: np.ndarray, column: int, row: int) -> np.ndarray:
    """One tile and its gutter. East and west wrap around the Earth; past a
    pole there is nothing, so the last row is repeated."""
    height, width = level.shape[:2]
    across = np.arange(column * TILE - GUTTER, (column + 1) * TILE + GUTTER) % width
    down = np.clip(np.arange(row * TILE - GUTTER, (row + 1) * TILE + GUTTER), 0, height - 1)
    return level[np.ix_(down, across)]


def cut(level: np.ndarray, folder: Path) -> tuple[int, int]:
    """Write one level's tiles. Returns how many there are and their weight."""
    folder.mkdir(parents=True)
    places = [(column, row) for row in range(level.shape[0] // TILE) for column in range(level.shape[1] // TILE)]

    def write(place: tuple[int, int]) -> int:
        path = folder / f"{place[0]}_{place[1]}.webp"
        Image.fromarray(with_gutter(level, *place)).save(path, "WEBP", quality=QUALITY, method=6)
        return path.stat().st_size

    with ThreadPoolExecutor(8) as pool:
        return len(places), sum(pool.map(write, places))


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    folder = Path(sys.argv[1])
    Image.MAX_IMAGE_PIXELS = 300_000_000
    originals = {name: folder / address.rsplit("/", 1)[-1] for name, address in SOURCES.items()}
    for name, path in originals.items():
        if not path.is_file():
            print(f"{path} is missing. Download it from {SOURCES[name]}")
            return 1
    if OUT.exists():
        shutil.rmtree(OUT)
    for name, path in originals.items():
        picture = Image.open(path).convert("RGB")
        width = BASE << TOP[name]
        if picture.width != width:
            picture = picture.resize((width, width // 2), Image.LANCZOS)
        level = np.asarray(picture)
        if name == "day":
            level = in_bands(level, brighten_land)
        for number in range(TOP[name], -1, -1):
            count, weight = cut(level, OUT / name / str(number))
            print(f"{name} level {number}: {level.shape[1]} wide, {count} tiles, {weight / 1e6:.2f} MB", flush=True)
            if number:
                level = np.asarray(Image.fromarray(level).reduce(2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
