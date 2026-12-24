/*
 * ISS Track (web): the flat map for a browser that cannot run earth.js, such
 * as one with its graphics chip turned off. The same pictures from NASA, drawn
 * without help: day everywhere, then night laid over the dark side.
 */
import { circle } from '/views.js';
import { tileAddress } from '/earth.js';

const LEVEL = 1, COLUMNS = 4, ROWS = 2;
const TILE = 675, GUTTER = 8;

export function createPlainEarth(canvas, changed) {
  const ctx = canvas.getContext('2d');
  const tiles = [];
  for (const set of ['day', 'night']) {
    for (let row = 0; row < ROWS; row++) {
      for (let column = 0; column < COLUMNS; column++) {
        const image = new Image();
        image.onload = changed;
        image.src = tileAddress(set, LEVEL, column, row);
        tiles.push({ set, row, column, image });
      }
    }
  }

  function lay(set, width, height) {
    // Whole dots, so that no line shows between two tiles.
    const x = (column) => Math.round(column * width / COLUMNS);
    const y = (row) => Math.round(row * height / ROWS);
    for (const { set: which, row, column, image } of tiles) {
      if (which !== set || !image.complete || !image.naturalWidth) continue;
      ctx.drawImage(image, GUTTER, GUTTER, TILE, TILE,
        x(column), y(row), x(column + 1) - x(column), y(row + 1) - y(row));
    }
  }

  function draw(view, pixelRatio, sun) {
    const width = Math.round(view.width * pixelRatio), height = Math.round(view.height * pixelRatio);
    canvas.width = width;
    canvas.height = height;
    lay('day', width, height);
    if (!sun) return;
    // The edge of night is the circle a quarter of the Earth from the Sun.
    // From west to east it is one line across the map, and night is on the
    // side of the pole the Sun does not reach.
    const edge = circle(sun.lat, sun.lon, Math.PI / 2, 720)
      .sort((a, b) => a.lon - b.lon)
      .map((p) => [(p.lon + 180) / 360 * width, (90 - p.lat) / 180 * height]);
    const dark = sun.lat > 0 ? height : 0;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, dark);
    ctx.lineTo(0, edge[0][1]);
    for (const [x, y] of edge) ctx.lineTo(x, y);
    ctx.lineTo(width, edge[edge.length - 1][1]);
    ctx.lineTo(width, dark);
    ctx.closePath();
    ctx.clip();
    lay('night', width, height);
    ctx.restore();
  }

  return { draw };
}
