/*
 * ISS Track (web) map: the station and its tracks, the observer's ring and
 * the next pass, drawn over the Earth in any of four views.
 *
 * Two layers make the map. The lower one is the Earth itself (earth.js, or
 * plain-earth.js where the browser cannot run it). The upper one, drawn here,
 * is everything on top of it. Both place things by the same rules, which are
 * in views.js.
 *
 * Nothing here computes an orbit. The page draws the track it is given.
 */
import { EARTH_KM, PLACE_REACH, VIEW_KINDS, circle, makeView } from '/views.js';
import { createEarth } from '/earth.js';
import { createPlainEarth } from '/plain-earth.js';
import { createViewMenu } from '/view-menu.js';

const RAD = Math.PI / 180;
const MILES = 0.621371;

const ISSIMAGESRC = '/assets/images/iss_tiny.png';
const SUNIMAGESRC = '/vendor/images/sun_128.png';
const MOONIMAGESRC = '/assets/images/moon_128.png';

// Everything about the orbit comes from the service, which runs the
// integration's engine. This page draws the track it is given and
// computes no position of its own.
let track = null;
let trackTimer = null;
let overlay = { observer: null, pass: null };
const trackListeners = [];
const TRACK_REFRESH_MS = 5 * 60 * 1000;
const TRACK_RETRY_MS = 15 * 1000;

const box = document.getElementById('map-box');
let earthCanvas = document.getElementById('earthPicture');
const canvas = document.getElementById('earthCanvas');
const ctx = canvas.getContext('2d');
const viewButton = document.getElementById('view-button');
const followButton = document.getElementById('follow');
const caption = document.getElementById('map-caption');
const waitmsg = document.getElementById('waitmsg');
const fullscreenToggle = document.getElementById('fullscreen-toggle');
const tooltip = document.getElementById('iss-tooltip');
const videoModal = document.getElementById('videoModal');
const modalIframe = videoModal.querySelector('iframe');
const videoNotice = document.getElementById('videoNotice');
const closeButton = document.querySelector('.close');
const latEl = document.getElementById('lat');
const lonEl = document.getElementById('lon');
const altEl = document.getElementById('alt');
const speedEl = document.getElementById('speed');
const timeEl = document.getElementById('time');
const tleInfo = document.getElementById('tle-info');

let useMetric = false;
let earth = null;
let chosen = 'flat';     // the view someone picked
let turned = null;       // where the globe was turned to by hand, or null while it follows
let view = null;         // the view as last drawn
let currentISS = { x: 0, y: 0, size: 50, valid: false };

// ----- what the page tells the map ----------------------------------------

// The passes drawer tells the map whose sky to ring and which pass to mark.
export function setOverlay(value) {
  overlay = value || { observer: null, pass: null };
  requestDraw();
}

// Miles or kilometers, decided by the page.
export function setUnits(metric) {
  useMetric = Boolean(metric);
  requestDraw();
}

// Called with the track each time it is fetched, so the page can show
// the age of the orbital elements.
export function onTrack(listener) {
  trackListeners.push(listener);
  if (track) listener(track);
}

export function setView(kind) {
  chosen = VIEW_KINDS.includes(kind) ? kind : 'flat';
  turned = null;
  requestDraw();
}

// The view on the map: the one chosen, unless it cannot be drawn here. The
// view from your place needs a place.
function shownKind() {
  if (!earth || !earth.round) return 'flat';
  return chosen === 'place' && !overlay.observer ? 'flat' : chosen;
}

// ----- pictures -----------------------------------------------------------

function picture(address) {
  const image = new Image();
  image.onload = requestDraw;
  image.onerror = () => console.error(`Failed to load ${address}`);
  image.src = address;
  return image;
}
const issImage = picture(ISSIMAGESRC);
const sunImage = picture(SUNIMAGESRC);
const moonImage = picture(MOONIMAGESRC);
const ready = (image) => image.complete && image.naturalWidth > 0;

// ----- the track ----------------------------------------------------------

// Fetch the ground track around now. It is refreshed every few minutes;
// while a fetch fails, the last track keeps the map moving.
async function loadTrack() {
  clearTimeout(trackTimer);
  let delay = TRACK_REFRESH_MS;
  try {
    const response = await fetch('/api/track', { cache: 'no-store' });
    if (!response.ok) throw new Error(`track request failed (${response.status})`);
    track = await response.json();
    waitmsg.style.display = 'none';
    for (const listener of trackListeners) listener(track);
    requestDraw();
  } catch (err) {
    console.error("ISS Track data not available:", err);
    delay = TRACK_RETRY_MS;
    if (!track) {
      waitmsg.textContent = 'Waiting for orbital data…';
      waitmsg.style.display = 'block';
    }
  }
  trackTimer = setTimeout(loadTrack, delay);
}

function wrapLon(lon) {
  return ((lon + 540) % 360) - 180;
}

function lonBetween(a, b, f) {
  return wrapLon(a + (((b - a + 540) % 360) - 180) * f);
}

// The station's state at a moment, read off the track by interpolation.
function stateAt(ms) {
  if (!track) return null;
  const pos = (ms - track.start) / (track.step * 1000);
  const i = Math.floor(pos);
  if (i < 0 || i >= track.points.length - 1) return null;
  const f = pos - i;
  const a = track.points[i], b = track.points[i + 1];
  return {
    lat: a[0] + (b[0] - a[0]) * f,
    lon: lonBetween(a[1], b[1], f),
    altKm: a[2] + (b[2] - a[2]) * f,
    speedKps: a[3] + (b[3] - a[3]) * f
  };
}

// Where the Sun is overhead, from the samples sent with the track.
function sunAt(ms) {
  const sun = track && track.sun;
  if (!sun || sun.length < 2) return null;
  let i = 0;
  while (i < sun.length - 2 && sun[i + 1][0] <= ms) i++;
  const a = sun[i], b = sun[i + 1];
  const f = (ms - a[0]) / (b[0] - a[0]);
  return { lat: a[1] + (b[1] - a[1]) * f, lon: lonBetween(a[2], b[2], f) };
}

// The station's path between two moments, both ends included.
function orbitPoints(fromMs, toMs, stepMs = 15000) {
  const points = [];
  const steps = Math.max(1, Math.ceil((toMs - fromMs) / stepMs));
  for (let i = 0; i <= steps; i++) {
    const state = stateAt(fromMs + (toMs - fromMs) * i / steps);
    if (state) points.push({ lat: state.lat, lon: state.lon });
  }
  return points;
}

function getMoonPosition(date = new Date()) {
  if (typeof Astronomy === 'undefined') {
    return null; // the library has not arrived yet, or did not load
  }
  const dummyObserver = new Astronomy.Observer(0, 0, 0);
  const equ = Astronomy.Equator('Moon', date, dummyObserver, true, true);
  const ra = equ.ra;
  const dec = equ.dec;
  const gmst = Astronomy.SiderealTime(date);
  let moonLonDeg = (ra - gmst) * 15;
  while (moonLonDeg > 180) moonLonDeg -= 360;
  while (moonLonDeg < -180) moonLonDeg += 360;
  const moonLatDeg = dec;
  return { lat: moonLatDeg, lon: moonLonDeg };
}

// ----- drawing ------------------------------------------------------------

// A line through places on the Earth, or at the station's height above them
// (lift). It is broken where it goes out of view and at the flat map's edge.
function drawLine(points, color, width = 2, { dash = [], lift = 1 } = {}) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.setLineDash(dash);
  ctx.beginPath();
  let last = null;
  for (const point of points) {
    const at = view.project(point.lat, point.lon, lift);
    if (!at.on) {
      last = null;
      continue;
    }
    if (last && Math.abs(at.x - last.x) < view.width / 2) ctx.lineTo(at.x, at.y);
    else ctx.moveTo(at.x, at.y);
    last = at;
  }
  ctx.stroke();
  ctx.restore();
}

function drawIcon(image, place, size) {
  if (!ready(image) || !place) return;
  const at = view.project(place.lat, place.lon);
  if (at.on) ctx.drawImage(image, at.x - size / 2, at.y - size / 2, size, size);
}

function drawGrid() {
  if (view.kind === 'place') return; // it has compass marks and rings instead
  const step = view.kind === 'station' ? 10 : 30;
  const flat = view.kind === 'flat';
  const faint = `rgba(255, 255, 255, ${flat ? 0.3 : 0.2})`;
  const dash = [5, 5];
  for (let lat = -90 + step; lat < 90; lat += step) {
    const line = Array.from({ length: 241 }, (_, i) => ({ lat, lon: -180 + i * 1.5 }));
    drawLine(line, flat && lat === 0 ? 'red' : faint, 1, { dash });
  }
  for (let lon = -180; lon < 180; lon += step) {
    const line = Array.from({ length: 181 }, (_, i) => ({ lat: -90 + i, lon }));
    drawLine(line, flat && lon === 0 ? 'blue' : faint, 1, { dash });
  }
}

// The view from your place is a chart: rings at round distances, and the
// compass around the edge.
function drawChart(who) {
  const { cx, cy, radius } = view;
  const unit = useMetric ? 1 : 1 / MILES;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = "700 13px 'Roboto Condensed', Arial, sans-serif";
  for (let far = 1000; far * unit < PLACE_REACH * EARTH_KM * 0.99; far += 1000) {
    const angle = far * unit / EARTH_KM;
    drawLine(circle(who.latitude, who.longitude, angle), 'rgba(255, 255, 255, 0.32)', 1);
    const out = angle / PLACE_REACH * radius;
    if (radius - out < 26 && radius < 220) continue; // no room for it on a phone
    const x = cx + out * Math.sin(2.25), y = cy - out * Math.cos(2.25);
    const text = `${far.toLocaleString('en-US')} ${useMetric ? 'km' : 'mi'}`;
    const width = ctx.measureText(text).width + 8;
    ctx.fillStyle = 'rgba(15, 16, 19, 0.75)';
    ctx.fillRect(x - width / 2, y - 9, width, 18);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.fillText(text, x, y + 0.5);
  }
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let degrees = 0; degrees < 360; degrees += 5) {
    if (degrees % 90 === 0) continue; // a letter stands there
    const long = degrees % 45 === 0 ? 7 : 4;
    const e = Math.sin(degrees * RAD), n = Math.cos(degrees * RAD);
    ctx.moveTo(cx + radius * e, cy - radius * n);
    ctx.lineTo(cx + (radius + long) * e, cy - (radius + long) * n);
  }
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, 2 * Math.PI);
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = "700 15px 'Roboto Condensed', Arial, sans-serif";
  for (const [letter, e, n] of [['N', 0, 1], ['E', 1, 0], ['S', 0, -1], ['W', -1, 0]]) {
    ctx.fillText(letter, cx + e * (radius + 12), cy - n * (radius + 13));
  }
  ctx.restore();
}

// The observer's ring (everywhere the station is at least 10 degrees up
// for them) and the ground track of their next matching pass.
function drawOverlay(altKm) {
  const who = overlay.observer;
  if (who) {
    const ratio = EARTH_KM / (EARTH_KM + altKm);
    const floor = 10 * RAD;
    const reach = Math.acos(ratio * Math.cos(floor)) - floor;
    drawLine(circle(who.latitude, who.longitude, reach), 'rgba(133, 183, 235, 0.95)');
    const at = view.project(who.latitude, who.longitude);
    if (at.on) {
      ctx.save();
      ctx.fillStyle = 'rgb(133, 183, 235)';
      ctx.strokeStyle = 'rgb(20, 21, 24)';
      ctx.beginPath();
      ctx.arc(at.x, at.y, 4.5, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }
  const lift = view.rise;
  const pass = overlay.pass;
  if (pass) drawLine(orbitPoints(pass.start, pass.end, 10000), 'rgb(93, 202, 165)', 5, { lift });
  // Up for this observer but not visible: dashed and gray, never green.
  const unseen = overlay.unseen;
  if (unseen) {
    // A dark bed first, so the dashes read as gray and not as gaps in the
    // yellow track underneath.
    const points = orbitPoints(unseen.start, unseen.end, 10000);
    drawLine(points, 'rgb(40, 44, 60)', 5, { lift });
    drawLine(points, 'rgb(190, 194, 204)', 3, { dash: [7, 6], lift });
  }
}

function drawISS(lat, lon) {
  const at = view.project(lat, lon, view.rise);
  if (!at.on || !ready(issImage)) {
    currentISS = { x: 0, y: 0, size: 50, valid: false };
    return;
  }
  const width = view.width <= 480 ? 46 : 56;
  const height = width * issImage.naturalHeight / issImage.naturalWidth;
  currentISS = { x: at.x, y: at.y, size: width, valid: true };
  ctx.save();
  ctx.shadowBlur = 10;
  ctx.shadowColor = 'rgba(255, 255, 255, 0.7)';
  ctx.drawImage(issImage, at.x - width / 2, at.y - height / 2, width, height);
  ctx.restore();
}

// Which way the tracks run off the flat map, one lap back and one lap ahead.
// The other views show the laps as rings, where the ends need no arrows.
function drawArrow(from, toward, label, color, ahead) {
  const a = view.project(from.lat, from.lon), b = view.project(toward.lat, toward.lon);
  const angle = ahead ? Math.atan2(a.y - b.y, a.x - b.x) : Math.atan2(b.y - a.y, b.x - a.x);
  const tipX = a.x + Math.cos(angle) * 20, tipY = a.y + Math.sin(angle) * 20;
  ctx.save();
  ctx.translate(tipX, tipY);
  ctx.rotate(angle);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-20, 0);
  ctx.lineTo(-8, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-10, -8);
  ctx.lineTo(-10, 8);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.fillStyle = color;
  ctx.font = "13px 'Roboto Condensed', Arial, sans-serif";
  ctx.textAlign = ahead ? 'right' : 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, tipX + (ahead ? -15 : 15), tipY + (ahead ? -5 : 5));
  ctx.restore();
}

function drawTracks(state) {
  const now = Date.now();
  const lap = track.period_minutes * 60 * 1000;
  const past = orbitPoints(now - lap, now);
  const ahead = orbitPoints(now, now + lap);
  const lift = view.rise;
  drawLine(past, 'white', 2, { lift });
  drawLine(ahead, 'yellow', 2, { lift });
  drawOverlay(state.altKm);
  // From the station, this ring would only be a second horizon.
  if (view.kind !== 'station') {
    drawLine(circle(state.lat, state.lon, Math.asin(2000 / (EARTH_KM + state.altKm))), 'rgba(0, 255, 0, 0.5)');
  }
  if (view.kind === 'flat') {
    if (past.length > 1) drawArrow(past[0], past[1], '-1.5h', 'white', false);
    if (ahead.length > 1) drawArrow(ahead[ahead.length - 1], ahead[ahead.length - 2], '+1.5h', 'yellow', true);
  }
}

function drawStale() {
  ctx.save();
  ctx.translate(view.width / 2, view.height / 2);
  ctx.rotate(-Math.PI / 4);
  ctx.font = '60px Arial';
  ctx.fillStyle = 'rgba(255, 0, 0, 0.3)';
  ctx.textAlign = 'center';
  ctx.fillText('STALE TLE DATA', 0, 0);
  ctx.restore();
}

function captionFor(kind, altKm) {
  const unit = useMetric ? 'km' : 'miles';
  if (kind === 'place') return `Centered on ${overlay.observer.name || 'your place'}. Rings every 1,000 ${unit}.`;
  if (kind !== 'station') return '';
  const horizon = Math.acos(EARTH_KM / (EARTH_KM + altKm)) * EARTH_KM * (useMetric ? 1 : MILES);
  return `Straight down, north up. The horizon is ${(Math.round(horizon / 100) * 100).toLocaleString('en-US')} ${unit} away.`;
}

function centerOf(kind, state) {
  if (kind === 'place') return { lat: overlay.observer.latitude, lon: overlay.observer.longitude };
  if (kind === 'globe' && turned) return turned;
  if (!state) return { lat: 0, lon: 0 };
  // The globe leans toward the equator, so that the orbit reads as a ring.
  return { lat: state.lat * (kind === 'globe' ? 0.6 : 1), lon: state.lon };
}

let drawPending = false;
export function requestDraw() {
  if (drawPending || !earth) return;
  drawPending = true;
  requestAnimationFrame(() => {
    drawPending = false;
    drawEverything();
  });
}

function drawEverything() {
  const kind = shownKind();
  box.classList.toggle('round', kind !== 'flat');
  showInMenu(kind);
  const width = box.clientWidth, height = box.clientHeight;
  if (!(width > 0 && height > 0)) return;
  const state = stateAt(Date.now());
  const altKm = state ? state.altKm : 420;
  const half = Math.min(width, height) / 2;
  const margin = {
    flat: 0,
    globe: half - (half - 12) / (1 + altKm / EARTH_KM), // room for the orbit around it
    place: 26,
    station: 18,
  }[kind];
  view = makeView({ kind, width, height, center: centerOf(kind, state), altKm, margin });
  const ratio = Math.max(1, window.devicePixelRatio || 1);
  const sun = sunAt(Date.now());
  earth.draw(view, ratio, sun);

  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  drawGrid();
  if (kind === 'place') drawChart(overlay.observer);
  drawIcon(sunImage, sun, 40);
  drawIcon(moonImage, getMoonPosition(), 40);
  followButton.hidden = !(kind === 'globe' && turned);
  canvas.classList.toggle('can-turn', kind === 'globe');
  const words = captionFor(kind, altKm);
  if (caption.textContent !== words) caption.textContent = words;
  if (!state) {
    currentISS.valid = false;
    return;
  }
  drawTracks(state);
  drawISS(state.lat, state.lon);
  if (track.tle && track.tle.stale) drawStale();
  updateInfoPanel(state.lat, state.lon, state.altKm, state.speedKps);
  updateTLEInfo();
}

// ----- the live video -----------------------------------------------------

// The player is fetched from YouTube only when someone opens the video, and
// dropped again on close: until then the page asks YouTube for nothing, which
// is what the privacy page promises.
//
// NASA gives each new stream a new address and the old one stops for good,
// so the page carries none: it asks the site which stream is live now. An
// answer with no id, or no answer, shows the notice instead of the player.
let modalOpen = false;

async function liveVideoId() {
  try {
    const response = await fetch('/api/video');
    if (!response.ok) return null;
    const id = (await response.json()).id;
    return typeof id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  } catch (err) {
    return null;
  }
}

async function openModal() {
  modalOpen = true;
  videoNotice.hidden = true;
  modalIframe.hidden = false;
  videoModal.style.display = 'flex';
  const id = await liveVideoId();
  if (!modalOpen) return; // closed while the answer was on its way
  if (id) {
    modalIframe.src = `https://www.youtube.com/embed/${id}?autoplay=1`;
  } else {
    modalIframe.hidden = true;
    videoNotice.hidden = false;
  }
}

function closeModal() {
  modalOpen = false;
  videoModal.style.display = 'none';
  modalIframe.src = 'about:blank';
}

window.onclick = function(event) {
  if (event.target === videoModal) {
    closeModal();
  }
};

// ----- the pointer: turning the globe, and the station's picture -----------

const CLICK_SLACK = 5; // a press that moves farther than this is a drag
let press = null;      // where the pointer went down, and the globe's center then
let wasDrag = false;

function overStation(event) {
  if (!currentISS.valid) return false;
  const rect = canvas.getBoundingClientRect();
  const reach = currentISS.size / 2;
  return Math.abs(event.clientX - rect.left - currentISS.x) <= reach
    && Math.abs(event.clientY - rect.top - currentISS.y) <= reach;
}

function hover(on) {
  tooltip.classList.toggle('tooltip-visible', on);
  canvas.classList.toggle('cursor-pointer', on);
  if (!on) return;
  const rect = canvas.getBoundingClientRect();
  const margin = 8;
  const keep = (value, most) => Math.max(margin, Math.min(value, most - margin));
  tooltip.style.left = `${keep(rect.left + currentISS.x - tooltip.offsetWidth / 2, window.innerWidth - tooltip.offsetWidth)}px`;
  tooltip.style.top = `${keep(rect.top + currentISS.y - 10, window.innerHeight - tooltip.offsetHeight)}px`;
}

function setupCanvasEvents() {
  canvas.addEventListener('pointerdown', (event) => {
    wasDrag = false;
    if (!view || view.kind !== 'globe' || event.button !== 0) return;
    press = { x: event.clientX, y: event.clientY, center: view.center };
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!press) {
      if (event.pointerType === 'mouse') hover(overStation(event));
      return;
    }
    const dx = event.clientX - press.x, dy = event.clientY - press.y;
    if (!wasDrag) {
      if (Math.hypot(dx, dy) < CLICK_SLACK) return;
      wasDrag = true;
      hover(false);
      canvas.setPointerCapture(event.pointerId);
      canvas.classList.add('turning');
    }
    const turn = 1 / (view.radius * RAD); // the ground follows the pointer
    turned = {
      lat: Math.max(-85, Math.min(85, press.center.lat + dy * turn)),
      lon: wrapLon(press.center.lon - dx * turn),
    };
    requestDraw();
  });
  for (const over of ['pointerup', 'pointercancel']) {
    canvas.addEventListener(over, () => {
      press = null;
      canvas.classList.remove('turning');
    });
  }
  canvas.addEventListener('pointerleave', () => { if (!press) hover(false); });
  canvas.addEventListener('click', (event) => {
    if (!wasDrag && overStation(event)) openModal();
  });
}

function setupOtherEvents() {
  fullscreenToggle.addEventListener('click', toggleFullScreen);
  closeButton.addEventListener('click', closeModal);
  followButton.addEventListener('click', () => {
    turned = null;
    requestDraw();
    viewButton.focus({ preventScroll: true }); // this button is about to go
  });
}

// ----- the strip under the map --------------------------------------------

function updateInfoPanel(lat, lon, altKm, speedKps) {
  if (isNaN(lat) || isNaN(lon) || isNaN(altKm) || isNaN(speedKps)) {
    console.warn("Invalid data for info panel:", { lat, lon, altKm, speedKps });
    return;
  }
  const latDir = lat >= 0 ? 'N' : 'S';
  const lonDir = lon >= 0 ? 'E' : 'W';
  const latAbs = Math.abs(lat).toFixed(1);
  const lonAbs = Math.abs(lon).toFixed(1);
  const speedKmh = speedKps * 3600;
  const alt = useMetric ? `${altKm.toFixed(0)} km` : `${(altKm * 0.621371).toFixed(0)} mi`;
  const speed = useMetric ? `${speedKmh.toFixed(0)} km/h` : `${(speedKmh * 0.621371).toFixed(0)} mph`;

  const now = new Date();
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = monthNames[now.getUTCMonth()];
  const day = String(now.getUTCDate()).padStart(2, '0');
  const hours = String(now.getUTCHours()).padStart(2, '0');
  const minutes = String(now.getUTCMinutes()).padStart(2, '0');
  const seconds = String(now.getUTCSeconds()).padStart(2, '0');
  const timeText = window.innerWidth <= 768
    ? `${hours}:${minutes}:${seconds} GMT`
    : `${month} ${day}, ${hours}:${minutes}:${seconds} GMT`;

  latEl.textContent = `${latAbs}° ${latDir}`;
  lonEl.textContent = `${lonAbs}° ${lonDir}`;
  altEl.textContent = alt;
  speedEl.textContent = speed;
  timeEl.textContent = timeText;
}

function updateTLEInfo() {
  const tle = track && track.tle;
  if (!tle || !tle.fetched_at) {
    tleInfo.textContent = "";
    return;
  }
  const format = {
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true
  };
  const lastUpdate = new Date(tle.fetched_at).toLocaleString('en-US', format);
  const nextUpdate = new Date(tle.next_refresh).toLocaleString('en-US', format);
  tleInfo.textContent = `Orbital elements updated ${lastUpdate} · next refresh ${nextUpdate} · times local`;
}

function toggleFullScreen() {
  if (!document.fullscreenElement) {
    const el = document.documentElement;
    if (el.requestFullscreen) el.requestFullscreen();
    else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
    else if (el.msRequestFullscreen) el.msRequestFullscreen();
  } else {
    if (document.exitFullscreen) document.exitFullscreen();
    else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
    else if (document.msExitFullscreen) document.msExitFullscreen();
  }
}

const FRAME_INTERVAL = 5000;

// ----- starting -----------------------------------------------------------

let showInMenu = () => {};

function createTheEarth() {
  const made = createEarth(earthCanvas, requestDraw);
  if (made) return { ...made, round: true };
  // A canvas that has been tried for 3D cannot be used for anything else.
  const fresh = earthCanvas.cloneNode();
  earthCanvas.replaceWith(fresh);
  earthCanvas = fresh;
  viewButton.hidden = true; // only the flat map can be drawn
  return { ...createPlainEarth(fresh, requestDraw), round: false };
}

// kind is the view to open on. picked(kind) is called when someone chooses
// one from the menu; the page answers with setView, or asks for a place first.
export async function start({ kind = 'flat', picked = setView } = {}) {
  showInMenu = createViewMenu(picked);
  earth = createTheEarth();
  setView(kind);
  setupCanvasEvents();
  setupOtherEvents();
  // The map's size changes with the window, full screen and the view.
  new ResizeObserver(requestDraw).observe(box);
  document.fonts.ready.then(requestDraw);
  await loadTrack();
  window.setInterval(requestDraw, FRAME_INTERVAL);
}
