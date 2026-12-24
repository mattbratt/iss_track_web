/*
 * ISS Track (web): draws the Earth, by day and by night, in any of the four
 * views, from NASA's pictures.
 *
 * The pictures come in small tiles at several sizes (tools/build_earth.py).
 * The page fetches only the tiles in view, at a size at least as sharp as the
 * screen, day tiles only where it is day and night tiles only where it is
 * night. A small program on the graphics chip then works out, for every dot
 * of the map, which spot on the Earth it shows, how high the Sun stands
 * there, and so which picture to take its color from.
 */
import { tilesInView, toBox } from '/views.js';

// These match tools/build_earth.py, and tests/test_earth.py checks that they do.
export const EDITION = '1';
export const TOP = { day: 4, night: 4 };
const BASE = 1350;
const TILE = 675;
const GUTTER = 8;

const SETS = ['day', 'night'];
const FULL = TILE + 2 * GUTTER;
const SHRINKS = 3; // the size as sent, a half and a quarter
const AT_ONCE = 8;
const UPLOADS_PER_DRAW = 6;
const MOST_LAYERS = 160;
const SPARE_LAYERS = 8;
const RETRY_MS = 15 * 1000;
const RAD = Math.PI / 180;

// How high the Sun stands, in degrees, where the day picture is all there is
// and where the night one is. In between one fades into the other.
const DAY_FROM = 2;
const NIGHT_FROM = -8;

const VERTEX = `#version 300 es
in vec2 corner;
void main() { gl_Position = vec4(corner, 0.0, 1.0); }`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
precision highp sampler2DArray;
uniform int kind;
uniform vec2 size, middle;
uniform float radius, rise, reach, shaded;
uniform vec3 C, E, N, sun;
uniform sampler2DArray tiles;
uniform usampler2D dayIndex, nightIndex;
out vec4 color;
const float PI = 3.141592653589793;
const vec3 SPACE = vec3(0.059, 0.063, 0.075);
const vec3 UNLOADED = vec3(0.02, 0.05, 0.12);

vec3 picture(usampler2D index, vec2 where, vec2 dx, vec2 dy) {
  vec2 grid = vec2(textureSize(index, 0));
  uvec2 found = texelFetch(index, ivec2(min(where * grid, grid - 1.0)), 0).rg;
  if (found.r == 0u) return UNLOADED;
  // A tile from a coarser level covers several squares of this grid.
  vec2 span = grid / float(1u << found.g);
  float keep = ${TILE}.0 / ${FULL}.0, edge = ${GUTTER}.0 / ${FULL}.0;
  vec2 at = fract(where * span) * keep + edge;
  return textureGrad(tiles, vec3(at, float(found.r - 1u)), dx * span * keep, dy * span * keep).rgb;
}

void main() {
  vec2 dot_ = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  vec3 ground;
  float cover = 1.0, out_ = 0.0;
  if (kind == 0) {
    float lon = (dot_.x / size.x * 2.0 - 1.0) * PI, lat = (0.5 - dot_.y / size.y) * PI;
    ground = vec3(cos(lat) * cos(lon), cos(lat) * sin(lon), sin(lat));
  } else {
    vec2 from = vec2(dot_.x - middle.x, middle.y - dot_.y) / radius;
    out_ = length(from);
    float r = clamp(out_, 1e-6, 1.0), angle;
    if (kind == 1) angle = asin(r);
    else if (kind == 2) angle = r * reach;
    else {
      // The line of sight from the station, and where it meets the Earth.
      float slope = r / sqrt(rise * rise - 1.0);
      angle = asin(min(1.0, rise * slope / sqrt(1.0 + slope * slope))) - atan(slope);
    }
    vec2 toward = from / max(out_, 1e-6);
    ground = cos(angle) * C + sin(angle) * (toward.x * E + toward.y * N);
    cover = clamp((1.0 - out_) * radius + 0.5, 0.0, 1.0);
  }
  vec2 where = vec2(atan(ground.y, ground.x) / (2.0 * PI) + 0.5, 0.5 - asin(clamp(ground.z, -1.0, 1.0)) / PI);
  // How fast the picture passes under neighboring dots decides how it is
  // blended. At the date line it seems to jump a whole Earth: undo that.
  vec2 dx = dFdx(where), dy = dFdy(where);
  dx.x -= round(dx.x);
  dy.x -= round(dy.x);
  float height = degrees(asin(clamp(dot(ground, sun), -1.0, 1.0)));
  float light = mix(1.0, smoothstep(${NIGHT_FROM.toFixed(1)}, ${DAY_FROM.toFixed(1)}, height), shaded);
  vec3 seen = vec3(0.0);
  if (light > 0.0) seen += light * picture(dayIndex, where, dx, dy);
  if (light < 1.0) seen += (1.0 - light) * picture(nightIndex, where, dx, dy);
  if (kind == 1) seen *= 0.6 + 0.4 * pow(max(0.0, 1.0 - out_ * out_), 0.3);
  seen = mix(SPACE, seen, cover);
  if ((kind == 1 || kind == 3) && out_ > 1.0) {
    seen = mix(seen, vec3(0.43, 0.67, 0.92), 0.6 * exp(-(out_ - 1.0) * 45.0));
  }
  color = vec4(seen, 1.0);
}`;

const opposite = (sun) => ({ lat: -sun.lat, lon: sun.lon > 0 ? sun.lon - 180 : sun.lon + 180 });

// The smallest level at least as wide as the screen needs, or the widest.
export function levelFor(pixelsAround, top) {
  let level = 0;
  while (level < top && (BASE << level) < pixelsAround) level++;
  return level;
}

// The tiles a view needs from one set: the ones in view that have some day,
// or some night, on them.
export function tilesNeeded(view, set, level, sun) {
  return tilesInView(view, level).filter(({ box }) => {
    if (!sun) return set === 'day';
    if (set === 'day') return toBox(sun.lat, sun.lon, box) < (90 - NIGHT_FROM) * RAD;
    const dark = opposite(sun);
    return toBox(dark.lat, dark.lon, box) < (90 + DAY_FROM) * RAD;
  });
}

// What a view needs from both sets at the sharpness of a screen. A screen so
// large that the tiles would not fit in memory gets the next level down.
export function plan(view, pixelRatio, sun, most = MOST_LAYERS - SPARE_LAYERS) {
  for (let less = 0; ; less++) {
    const wanted = [], levels = {};
    for (const set of SETS) {
      const level = Math.max(0, levelFor(view.around * pixelRatio, TOP[set]) - less);
      levels[set] = level;
      for (const tile of tilesNeeded(view, set, level, sun)) wanted.push({ set, level, ...tile });
    }
    if (wanted.length <= most || less >= Math.max(TOP.day, TOP.night)) {
      return { levels, wanted: wanted.sort((a, b) => a.away - b.away) };
    }
  }
}

export const tileAddress = (set, level, column, row) => (
  `/assets/earth/${EDITION}/${set}/${level}/${column}_${row}.webp`
);

/*
 * The drawing itself. changed() is called when a tile has arrived and the
 * Earth should be drawn again. Returns null where the browser cannot do it;
 * the page then falls back to the flat map drawn the old way.
 */
export function createEarth(canvas, changed) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
  if (!gl) return null;

  const store = new Map(); // address -> { image, state, layer, used, retryAt }
  let uniforms, array, indexes, layers = 0, free = [], loading = 0, turn = 0, lost = false;

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      throw new Error(gl.getShaderInfoLog(shader));
    }
    return shader;
  }

  function setUp() {
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(gl.getProgramInfoLog(program));
    }
    gl.useProgram(program);
    uniforms = {};
    for (const name of ['kind', 'size', 'middle', 'radius', 'rise', 'reach', 'shaded', 'C', 'E', 'N', 'sun',
      'tiles', 'dayIndex', 'nightIndex']) uniforms[name] = gl.getUniformLocation(program, name);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, 'corner');
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.uniform1i(uniforms.tiles, 0);
    indexes = {};
    SETS.forEach((set, i) => {
      indexes[set] = gl.createTexture();
      gl.activeTexture(gl.TEXTURE1 + i);
      gl.bindTexture(gl.TEXTURE_2D, indexes[set]);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.uniform1i(uniforms[`${set}Index`], 1 + i);
    });
    array = null;
    layers = 0;
    free = [];
    for (const tile of store.values()) tile.layer = -1;
  }

  // Room for this many tiles on the graphics chip. Growing it starts it
  // afresh; the tiles already here go straight back in.
  function makeRoom(count) {
    if (count <= layers) return false;
    layers = Math.min(MOST_LAYERS, Math.max(count, Math.ceil(layers * 1.5)));
    if (array) gl.deleteTexture(array);
    array = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, array);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, SHRINKS, gl.RGBA8, FULL, FULL, layers);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const slanted = gl.getExtension('EXT_texture_filter_anisotropic');
    if (slanted) {
      gl.texParameterf(gl.TEXTURE_2D_ARRAY, slanted.TEXTURE_MAX_ANISOTROPY_EXT,
        Math.min(4, gl.getParameter(slanted.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    }
    free = Array.from({ length: layers }, (_, i) => layers - 1 - i);
    for (const tile of store.values()) tile.layer = -1;
    return true;
  }

  function freeLayer() {
    if (free.length) return free.pop();
    let oldest = null;
    for (const tile of store.values()) {
      if (tile.layer >= 0 && tile.used < turn && (!oldest || tile.used < oldest.used)) oldest = tile;
    }
    if (!oldest) return -1;
    const layer = oldest.layer;
    oldest.layer = -1;
    return layer;
  }

  async function fetchTile(address, tile) {
    tile.state = 'loading';
    loading++;
    const image = new Image();
    try {
      image.src = address;
      await image.decode();
      tile.image = image;
      tile.state = 'here';
    } catch (err) {
      tile.state = 'failed';
      tile.retryAt = Date.now() + RETRY_MS;
      window.setTimeout(changed, RETRY_MS + 50);
    }
    loading--;
    changed();
  }

  // Mark what is wanted, fetch what is missing and hand what has arrived to
  // the graphics chip, a few at a time so that turning the globe stays smooth.
  function gather(wanted, most) {
    let sent = 0, waiting = false;
    for (const want of wanted) {
      const address = tileAddress(want.set, want.level, want.column, want.row);
      let tile = store.get(address);
      if (!tile) {
        tile = { image: null, state: 'new', layer: -1, used: 0, retryAt: 0 };
        store.set(address, tile);
      }
      tile.used = turn;
    }
    for (const want of wanted) {
      const address = tileAddress(want.set, want.level, want.column, want.row);
      const tile = store.get(address);
      if (tile.state === 'new' || (tile.state === 'failed' && Date.now() >= tile.retryAt)) {
        if (loading < AT_ONCE) fetchTile(address, tile);
      } else if (tile.state === 'here' && tile.layer < 0) {
        if (sent >= most) {
          waiting = true;
          continue;
        }
        const layer = freeLayer();
        if (layer < 0) continue;
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, FULL, FULL, 1, gl.RGBA, gl.UNSIGNED_BYTE, tile.image);
        tile.layer = layer;
        sent++;
      }
    }
    if (sent) gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    // Pictures long out of view are let go; the browser still has the files.
    if (store.size > 2 * MOST_LAYERS) {
      for (const [address, tile] of store) {
        if (tile.layer < 0 && tile.used < turn && tile.state !== 'loading') store.delete(address);
      }
    }
    return waiting;
  }

  // For every square of a set's level: the layer holding its tile, or the
  // sharpest coarser tile that has arrived, and how many levels up that is.
  function writeIndex(set, level) {
    const columns = 2 << level, rows = 1 << level;
    const cells = new Uint8Array(columns * rows * 2);
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        for (let up = 0; up <= level; up++) {
          const tile = store.get(tileAddress(set, level - up, column >> up, row >> up));
          if (tile && tile.layer >= 0) {
            cells[(row * columns + column) * 2] = tile.layer + 1;
            cells[(row * columns + column) * 2 + 1] = up;
            break;
          }
        }
      }
    }
    gl.activeTexture(gl.TEXTURE1 + SETS.indexOf(set));
    gl.bindTexture(gl.TEXTURE_2D, indexes[set]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8UI, columns, rows, 0, gl.RG_INTEGER, gl.UNSIGNED_BYTE, cells);
  }

  function draw(view, pixelRatio, sun) {
    if (lost || gl.isContextLost()) return;
    turn++;
    const width = Math.round(view.width * pixelRatio), height = Math.round(view.height * pixelRatio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    // The coarsest tiles come first, and stay: they cover the whole Earth
    // until the sharp ones arrive, and whenever the globe is turned quickly.
    const { levels, wanted } = plan(view, pixelRatio, sun);
    const base = [];
    for (const set of SETS) {
      for (const column of [0, 1]) if (levels[set] > 0) base.push({ set, level: 0, column, row: 0 });
    }
    const all = [...base, ...wanted];
    const afresh = makeRoom(Math.min(MOST_LAYERS, all.length + SPARE_LAYERS));
    gl.activeTexture(gl.TEXTURE0);
    const waiting = gather(all, afresh ? MOST_LAYERS : UPLOADS_PER_DRAW);
    for (const set of SETS) writeIndex(set, levels[set]);

    gl.viewport(0, 0, width, height);
    gl.uniform1i(uniforms.kind, ['flat', 'globe', 'place', 'station'].indexOf(view.kind));
    gl.uniform2f(uniforms.size, width, height);
    gl.uniform2f(uniforms.middle, view.cx * pixelRatio, view.cy * pixelRatio);
    gl.uniform1f(uniforms.radius, view.radius * pixelRatio);
    gl.uniform1f(uniforms.rise, view.rise);
    gl.uniform1f(uniforms.reach, view.reach);
    gl.uniform1f(uniforms.shaded, sun ? 1 : 0);
    gl.uniform3f(uniforms.C, ...view.C);
    gl.uniform3f(uniforms.E, ...view.E);
    gl.uniform3f(uniforms.N, ...view.N);
    const s = sun || { lat: 0, lon: 0 };
    const up = Math.cos(s.lat * RAD);
    gl.uniform3f(uniforms.sun, up * Math.cos(s.lon * RAD), up * Math.sin(s.lon * RAD), Math.sin(s.lat * RAD));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (waiting) changed();
  }

  // A phone can take the graphics chip away from a page in the background.
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    lost = true;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    setUp();
    lost = false;
    changed();
  });

  try {
    setUp();
  } catch (err) {
    console.error('The Earth cannot be drawn on this graphics chip:', err);
    return null;
  }
  // settled() is true when every tile the last drawing wanted is on the map.
  return {
    draw,
    settled: () => loading === 0 && ![...store.values()].some((t) => t.used === turn && t.layer < 0),
  };
}
