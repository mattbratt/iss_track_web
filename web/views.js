/*
 * ISS Track (web): the four ways the map can show the Earth, as geometry.
 *
 * A view turns a latitude and longitude into a point on the map and says
 * whether that point can be seen. Everything drawn over the Earth goes
 * through it, and web/earth.js bends NASA's pictures by the same rules, so
 * the lines and the land always agree.
 *
 * No orbit is computed here, and nothing here touches the page: the tests
 * run this file on its own and hold it to geometry worked out another way.
 */
const RAD = Math.PI / 180;
export const EARTH_KM = 6371;

// How far the map centered on your place reaches: 45 degrees of the Earth,
// about 5,000 km (3,100 miles) in every direction.
export const PLACE_REACH = 45 * RAD;

export const VIEW_KINDS = ['flat', 'globe', 'place', 'station'];

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// A place on the Earth as a direction from its center.
export function direction(lat, lon) {
  const up = Math.cos(lat * RAD);
  return [up * Math.cos(lon * RAD), up * Math.sin(lon * RAD), Math.sin(lat * RAD)];
}

const eastOf = (lon) => [-Math.sin(lon * RAD), Math.cos(lon * RAD), 0];
const northOf = (lat, lon) => [
  -Math.sin(lat * RAD) * Math.cos(lon * RAD),
  -Math.sin(lat * RAD) * Math.sin(lon * RAD),
  Math.cos(lat * RAD),
];

// The angle between two places, seen from the center of the Earth.
export function apart(latA, lonA, latB, lonB) {
  return Math.acos(Math.max(-1, Math.min(1, dot(direction(latA, lonA), direction(latB, lonB)))));
}

// A circle on the ground: every point the same angle away from a place.
export function circle(lat, lon, angle, steps = 180) {
  const c = direction(lat, lon), e = eastOf(lon), n = northOf(lat, lon);
  const points = [];
  for (let i = 0; i <= steps; i++) {
    const turn = i * 2 * Math.PI / steps;
    const p = [0, 1, 2].map((k) => (
      Math.cos(angle) * c[k] + Math.sin(angle) * (Math.sin(turn) * e[k] + Math.cos(turn) * n[k])
    ));
    points.push({ lat: Math.asin(Math.max(-1, Math.min(1, p[2]))) / RAD, lon: Math.atan2(p[1], p[0]) / RAD });
  }
  return points;
}

/*
 * One view, ready to draw with.
 *
 *   kind       'flat', 'globe', 'place' or 'station'
 *   width, height   the map's size in page pixels
 *   center     the place in the middle, { lat, lon } (the flat map has none)
 *   altKm      the station's height, for the globe's ring and its own view
 *   margin     page pixels kept clear around a round view
 */
export function makeView({ kind, width, height, center = { lat: 0, lon: 0 }, altKm = 420, margin = 18 }) {
  const rise = 1 + altKm / EARTH_KM; // the station's distance from the Earth's center, in Earth radii
  const flat = kind === 'flat';
  const cx = width / 2, cy = height / 2;
  const radius = flat ? width / 2 : Math.max(10, Math.min(width, height) / 2 - margin);
  const C = direction(center.lat, center.lon), E = eastOf(center.lon), N = northOf(center.lat, center.lon);
  // The horizon seen from the station, in the flat picture a camera pointing
  // straight down would take, one unit being the station's height.
  const rim = Math.sqrt((rise - 1) / (rise + 1));
  const reach = { flat: Math.PI, globe: Math.PI / 2, place: PLACE_REACH, station: Math.acos(1 / rise) }[kind];

  // lift is 1 for something on the ground and more for something above it.
  // Only the globe is seen from the side, so only there does it matter.
  function project(lat, lon, lift = 1) {
    if (flat) return { x: (lon + 180) * width / 360, y: (90 - lat) * height / 180, on: true };
    const p = direction(lat, lon);
    const x = dot(p, E), y = dot(p, N), z = dot(p, C);
    let scale, on;
    if (kind === 'globe') {
      scale = lift;
      on = z > 0 || Math.hypot(x, y) * lift > 1; // in front of the Earth, or past its edge
    } else if (kind === 'place') {
      const angle = Math.atan2(Math.hypot(x, y), z);
      scale = (angle < 1e-9 ? 1 : angle / Math.sin(angle)) / PLACE_REACH;
      on = angle <= PLACE_REACH;
    } else {
      scale = (rise - 1) / (rise - z) / rim;
      on = z >= 1 / rise;
    }
    return { x: cx + x * scale * radius, y: cy - y * scale * radius, on };
  }

  // How many page pixels wide a picture of the whole Earth must be to be as
  // sharp as this view is at its center, where it is largest.
  const around = flat ? width : 2 * Math.PI * radius * { globe: 1, place: 1 / PLACE_REACH, station: 1 / rim }[kind];

  return { kind, width, height, center, cx, cy, radius, rise, reach, around, C, E, N, project };
}

// The angle from a place to the nearest point of a box of latitudes and
// longitudes. Never more than the true angle, so no tile in view is missed.
export function toBox(lat, lon, box) {
  const inside = (((lon - box.west) % 360) + 360) % 360 <= box.east - box.west;
  if (inside) return Math.max(0, box.south - lat, lat - box.north) * RAD;
  let least = Math.PI;
  const steps = 32, step = (box.north - box.south) / steps;
  for (const edge of [box.west, box.east]) {
    for (let i = 0; i <= steps; i++) least = Math.min(least, apart(lat, lon, box.south + i * step, edge));
  }
  return Math.max(0, least - step / 2 * RAD);
}

// The tiles of one level that a view shows, nearest the center first.
export function tilesInView(view, level) {
  const columns = 2 << level, rows = 1 << level, size = 180 / rows;
  const found = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const box = {
        west: column * size - 180, east: (column + 1) * size - 180,
        north: 90 - row * size, south: 90 - (row + 1) * size,
      };
      const away = view.kind === 'flat' ? 0 : toBox(view.center.lat, view.center.lon, box);
      if (away <= view.reach) found.push({ column, row, box, away });
    }
  }
  return found.sort((a, b) => a.away - b.away);
}
