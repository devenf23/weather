// Draws weather, isobars, labels and particles on canvases above Leaflet.
import L from "leaflet";
import { feature } from "topojson-client";
import world from "world-atlas/countries-50m.json";
import cities from "./cities.json";
import { startBase, syncBase } from "./basemap.js";
import { LAYERS, format, table } from "./layers.js";

const $ = (s) => document.querySelector(s);
const names = ["heat", "lines", "flow", "labels"];
const [heat, lines, flow, labels] = names.map((id) =>
  $("#" + id).getContext("2d"),
);
const ghost = $("#ghost").getContext("2d");
const FONT = '-apple-system,"Segoe UI",Roboto,"Helvetica Neue",sans-serif';
const clamp = (v, min, max) => Math.max(min, Math.min(v, max));
const DEG = Math.PI / 180;
const worldY = (lat) =>
  128 - (128 / Math.PI) * Math.asinh(Math.tan(clamp(lat, -85.05, 85.05) * DEG));
const worldX = (lon) => ((lon + 180) / 360) * 256;

export const map = L.map("map", {
  zoomControl: false,
  attributionControl: false,
  zoomAnimation: false,
  zoomSnap: 0,
  scrollWheelZoom: false,
  bounceAtZoomLimits: false,
  minZoom: Math.max(2, Math.ceil(Math.log2(innerWidth / 256))),
  // The same limit as Windy.
  maxZoom: 16,
  doubleClickZoom: false,
});

// ---- Smooth zoom ----
// Every input sets a target zoom. A critically damped spring moves there, so the
// speed never jumps between wheel steps. The place under the pointer stays still.
const PER_LEVEL = 90,
  STIFFNESS = 13;
const instant = matchMedia("(prefers-reduced-motion: reduce)");
const stopMotion = map._stop;
let zooming = null;
function zoomBy(delta, point = map.getSize().divideBy(2)) {
  const from = zooming ? zooming.goal : map.getZoom(),
    goal = clamp(from + delta, map.getMinZoom(), map.getMaxZoom());
  if (goal === map.getZoom() && !zooming) return;
  // containerPointToLatLng rounds to whole pixels, which adds up to a drift.
  const anchor = map.unproject(
    map.project(map.getCenter()).add(point).subtract(map.getSize().divideBy(2)),
  );
  if (zooming) return void Object.assign(zooming, { goal, point, anchor });
  // End any glide from an earlier drag.
  stopMotion.call(map);
  zooming = { goal, point, anchor, speed: 0, last: performance.now() };
  map._moveStart(true, false);
  zooming.frame = requestAnimationFrame(zoomStep);
}
function zoomStep(now) {
  const { goal, point, anchor, speed, last } = zooming,
    off = map.getZoom() - goal,
    dt = clamp(now - last, 4, 50) / 1000,
    pull = speed + STIFFNESS * off,
    decay = Math.exp(-STIFFNESS * dt),
    done = instant.matches || (Math.abs(off) < 0.002 && Math.abs(speed) < 0.03),
    zoom = done
      ? goal
      : clamp(
          goal + (off + pull * dt) * decay,
          map.getMinZoom(),
          map.getMaxZoom(),
        );
  zooming.speed = (speed - STIFFNESS * pull * dt) * decay;
  zooming.last = now;
  const middle = map
    .project(anchor, zoom)
    .subtract(point)
    .add(map.getSize().divideBy(2));
  map._move(map.unproject(middle, zoom), zoom);
  if (done) endZoom();
  else if (zooming) zooming.frame = requestAnimationFrame(zoomStep);
}
function endZoom() {
  if (!zooming) return;
  cancelAnimationFrame(zooming.frame);
  zooming = null;
  map._moveEnd(true);
}
// Leaflet calls this before a drag, a pinch or a jump.
map._stop = function () {
  endZoom();
  return stopMotion.call(this);
};
// The buttons and the keyboard come through here.
map.setZoom = function (zoom) {
  zoomBy(zoom - map.getZoom());
  return this;
};
map.getContainer().addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    if (map.dragging.moving()) return;
    let delta = L.DomEvent.getWheelDelta(e) / PER_LEVEL;
    // Trackpad pinches arrive as small wheel steps with ctrlKey set.
    if (e.ctrlKey && Math.abs(e.deltaY) < 50) delta *= 5;
    zoomBy(clamp(delta, -1, 1), map.mouseEventToContainerPoint(e));
  },
  { passive: false },
);
// Canvases extend past the window, so a drag only shifts them.
export const view = { W: 0, H: 0, pad: 0, z: 0, origin: L.point(0, 0) };
const HEAT = 0.5;
export function resize() {
  view.pad = innerWidth < 730 ? 80 : 128;
  view.W = innerWidth + 2 * view.pad;
  view.H = innerHeight + 2 * view.pad;
  const { W, H, pad } = view;
  for (const c of [heat, lines, flow, labels]) {
    const d =
      c === heat ? HEAT : c === flow ? 1 : Math.min(devicePixelRatio || 1, 2);
    c.canvas.width = Math.ceil(W * d);
    c.canvas.height = Math.ceil(H * d);
    c.canvas.style.cssText = `left:${-pad}px;top:${-pad}px;width:${W}px;height:${H}px`;
    if (c !== heat) c.setTransform(d, 0, 0, d, 0, 0);
  }
  ghost.canvas.style.cssText = heat.canvas.style.cssText;
}
const viewOrigin = () =>
  map
    .project(map.getCenter(), map.getZoom())
    .subtract([view.W / 2, view.H / 2]);
export function bounds() {
  const { W, H } = view,
    z = map.getZoom(),
    o = viewOrigin(),
    size = 256 * 2 ** z,
    lat = (y) =>
      Math.atan(Math.sinh(Math.PI * (1 - (2 * clamp(y, 0, size)) / size))) /
      DEG;
  return {
    north: lat(o.y),
    south: lat(o.y + H),
    west: (o.x / size) * 360 - 180,
    east: ((o.x + W) / size) * 360 - 180,
  };
}

const countries = feature(world, world.objects.countries)
  .features.map((f) => {
    const polygons =
      f.geometry.type === "Polygon"
        ? [f.geometry.coordinates]
        : f.geometry.coordinates;
    let best = { area: 0 };
    for (const [ring] of polygons) {
      let a = 0,
        x = 0,
        y = 0;
      for (let i = 1; i < ring.length; i++) {
        const p = ring[i - 1],
          q = ring[i],
          c = p[0] * q[1] - q[0] * p[1];
        a += c;
        x += (p[0] + q[0]) * c;
        y += (p[1] + q[1]) * c;
      }
      if (Math.abs(a) > best.area)
        best = { area: Math.abs(a), lon: x / (3 * a), lat: y / (3 * a) };
    }
    const name = f.properties.name.toUpperCase();
    return { name, x: worldX(best.lon), y: worldY(best.lat), ...best };
  })
  .filter((c) => c.area > 0.5)
  .sort((a, b) => b.area - a.area);
// Name, latitude, longitude, minimum zoom.
const seas = [
  ["ATLANTIC OCEAN", 34, -42, 2],
  ["PACIFIC OCEAN", 10, -140, 2],
  ["INDIAN OCEAN", -22, 78, 2],
  ["SOUTH ATLANTIC", -28, -16, 2],
  ["ARCTIC OCEAN", 80, 0, 2],
  ["SOUTHERN OCEAN", -60, 60, 2],
  ["NORTH SEA", 56.3, 3, 4],
  ["BALTIC SEA", 56.2, 18.8, 5],
  ["NORWEGIAN SEA", 67, 2, 4],
  ["BAY OF BISCAY", 45.4, -4.8, 5],
  ["MEDITERRANEAN SEA", 34.6, 18.5, 4],
  ["TYRRHENIAN SEA", 40, 12, 6],
  ["ADRIATIC SEA", 43, 15.2, 6],
  ["AEGEAN SEA", 38.8, 25, 6],
  ["BLACK SEA", 43.3, 34, 4],
  ["CASPIAN SEA", 41.5, 50.8, 4],
  ["RED SEA", 21, 38, 4],
  ["ARABIAN SEA", 15, 65, 3],
  ["BAY OF BENGAL", 14, 88, 3],
  ["SOUTH CHINA SEA", 13, 114, 4],
  ["PHILIPPINE SEA", 19, 131, 3],
  ["SEA OF JAPAN", 40, 135, 4],
  ["YELLOW SEA", 35.5, 123, 5],
  ["SEA OF OKHOTSK", 54, 149, 3],
  ["BERING SEA", 58, -178, 3],
  ["GULF OF ALASKA", 57, -145, 4],
  ["HUDSON BAY", 60, -86, 3],
  ["LABRADOR SEA", 58, -53, 4],
  ["GULF OF MEXICO", 25, -90, 3],
  ["CARIBBEAN SEA", 15, -75, 3],
  ["CORAL SEA", -17, 154, 3],
  ["TASMAN SEA", -38, 161, 3],
  ["CELTIC SEA", 50.3, -7.8, 6],
  ["ENGLISH CHANNEL", 50.1, -2, 7],
].map(([name, lat, lon, from]) => ({
  name,
  from,
  x: worldX(lon),
  y: worldY(lat),
}));

// "frame" holds the loaded fields: main, extra, wind, temp and pressure.
// "wide" is a coarser copy of main for the area around the view.
let frame = {};
export function setFrame(next) {
  frame = next;
}
export function sampleAt(field, lat, lon) {
  const out = new Float32Array(1);
  field?.row(lat, [lon], out, 0);
  return field ? out[0] : NaN;
}
function axes(step, w, h) {
  const { origin, z } = view,
    size = 256 * 2 ** z;
  const lons = Float64Array.from(
    { length: w },
    (_, i) => ((origin.x + (i + 0.5) * step) / size) * 360 - 180,
  );
  const lats = Array.from({ length: h }, (_, j) => {
    const y = (origin.y + (j + 0.5) * step) / size;
    return y < 0 || y > 1
      ? null
      : Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / DEG;
  });
  return { lons, lats };
}
function resample(field, step) {
  const w = Math.ceil(view.W / step),
    h = Math.ceil(view.H / step),
    out = new Float32Array(w * h).fill(NaN),
    { lons, lats } = axes(step, w, h);
  lats.forEach((lat, j) => {
    if (lat != null) field.row(lat, lons, out, j * w);
  });
  return { out, w, h };
}
function drawHeat() {
  const { layer, main, extra, wide, factor = 1, extraFactor = 1 } = frame,
    // A quarter of the pixels is enough while the map moves. The rain dots on
    // the cloud layer would change size, so that layer keeps its resolution.
    d = moving && layer !== "clouds" ? HEAT / 2 : HEAT,
    c = heat.canvas,
    w = Math.ceil(view.W * d),
    h = Math.ceil(view.H * d);
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  } else heat.clearRect(0, 0, w, h);
  if (!main) return;
  const def = LAYERS[layer],
    { lut, min, scale, top } = table(def.ramp),
    img = heat.createImageData(w, h),
    px = new Uint32Array(img.data.buffer),
    { lons, lats } = axes(view.W / w, w, h),
    a = new Float32Array(w),
    b = new Float32Array(w),
    wet = layer === "clouds" && extra ? table(LAYERS.rain.ramp) : null,
    rain = new Float32Array(w),
    wideA = new Float32Array(w),
    wideB = new Float32Array(w);
  for (let j = 0; j < h; j++) {
    if (lats[j] == null) continue;
    main[0].row(lats[j], lons, a, 0);
    main[1]?.row(lats[j], lons, b, 0);
    // Zooming out and long drags reach places that main does not cover yet.
    if (wide && a.some(Number.isNaN)) {
      wide.fields[0].row(lats[j], lons, wideA, 0);
      wide.fields[1]?.row(lats[j], lons, wideB, 0);
      for (let i = 0; i < w; i++)
        if (a[i] !== a[i]) {
          a[i] = (wideA[i] * wide.factor) / factor;
          b[i] = wideB[i];
        }
    }
    const stripe = wet && j % 2 === 0;
    if (stripe) extra.row(lats[j], lons, rain, 0);
    for (let i = 0; i < w; i++) {
      const v = def.value(a[i] * factor, b[i]);
      if (v !== v) {
        // The wave model has no values on land.
        if (layer === "waves") px[j * w + i] = 0xff6f6f6f;
        continue;
      }
      const r = stripe ? rain[i] * extraFactor : 0;
      if (r > 0.4 && (r > 1.5 || i % 2 === 0))
        px[j * w + i] =
          wet.lut[clamp((r - wet.min) * wet.scale, 0, wet.top) | 0];
      else px[j * w + i] = lut[clamp((v - min) * scale, 0, top) | 0];
    }
  }
  heat.putImageData(img, 0, 0);
}

function isobars(field) {
  const step = 10,
    { out, w, h } = resample(field, step);
  let g = out;
  for (let pass = 0; pass < 2; pass++) {
    const s = g.slice();
    for (let j = 1; j < h - 1; j++)
      for (let i = 1; i < w - 1; i++) {
        const k = j * w + i;
        s[k] = (g[k] * 4 + g[k - 1] + g[k + 1] + g[k - w] + g[k + w]) / 8;
      }
    g = s;
  }
  const gap = view.z < 6 ? 4 : 2,
    path = new Path2D(),
    tags = [];
  for (let j = 0; j < h - 1; j++)
    for (let i = 0; i < w - 1; i++) {
      const k = j * w + i,
        a = g[k],
        b = g[k + 1],
        c = g[k + w + 1],
        d = g[k + w],
        lo = Math.min(a, b, c, d),
        hi = Math.max(a, b, c, d);
      if (!(hi - lo < 60)) continue;
      for (let v = Math.ceil(lo / gap) * gap; v < hi; v += gap) {
        const hits = [];
        const edge = (p, q, x0, y0, x1, y1) => {
          if (p < v === q < v) return;
          const f = (v - p) / (q - p);
          hits.push([
            (i + 0.5 + x0 + (x1 - x0) * f) * step,
            (j + 0.5 + y0 + (y1 - y0) * f) * step,
          ]);
        };
        edge(a, b, 0, 0, 1, 0);
        edge(b, c, 1, 0, 1, 1);
        edge(d, c, 0, 1, 1, 1);
        edge(a, d, 0, 0, 0, 1);
        for (let n = 0; n + 1 < hits.length; n += 2) {
          path.moveTo(...hits[n]);
          path.lineTo(...hits[n + 1]);
        }
        if (
          hits.length &&
          !tags.some(
            (t) => Math.hypot(t.x - hits[0][0], t.y - hits[0][1]) < 210,
          )
        )
          tags.push({ x: hits[0][0], y: hits[0][1], text: v });
      }
    }
  lines.strokeStyle = "#ffffffb0";
  lines.lineWidth = 1.1;
  lines.stroke(path);
  lines.strokeStyle = "#000000a0";
  lines.lineWidth = 2.6;
  lines.font = "600 10px " + FONT;
  for (const t of tags) text(lines, format("pressure", t.text), t.x, t.y + 3);
  // Mark a cell as a high or low when it is the extreme within its window.
  const R = 14,
    marks = [];
  for (let j = R; j < h - R; j += 1)
    for (let i = R; i < w - R; i += 1) {
      const v = g[j * w + i];
      let max = true,
        min = true;
      for (let y = -R; y <= R && (max || min); y += 2)
        for (let x = -R; x <= R; x += 2) {
          if (!x && !y) continue;
          const q = g[(j + y) * w + i + x];
          if (!(q < v)) max = false;
          if (!(q > v)) min = false;
        }
      if (!max && !min) continue;
      const x = (i + 0.5) * step,
        y = (j + 0.5) * step;
      if (marks.some((m) => Math.hypot(m[0] - x, m[1] - y) < R * step))
        continue;
      marks.push([x, y]);
      lines.font = "700 22px " + FONT;
      text(lines, max ? "H" : "L", x, y);
      lines.font = "600 11px " + FONT;
      text(lines, format("pressure", v), x, y + 14);
    }
}
function text(pen, s, x, y) {
  pen.strokeText(s, x, y);
  pen.fillText(s, x, y);
}
function drawLines() {
  lines.clearRect(0, 0, view.W, view.H);
  lines.textAlign = "center";
  lines.lineJoin = "round";
  lines.fillStyle = "#ffffff";
  if (frame.pressure) isobars(frame.pressure);
  if (frame.layer !== "rain" || !frame.extra) return;
  const step = 16,
    { out, w } = resample(frame.extra, step);
  lines.fillStyle = "#ffffffd9";
  lines.font = "11px " + FONT;
  out.forEach((v, i) => {
    if (v * frame.extraFactor > 0.2)
      lines.fillText(
        "✱",
        ((i % w) + 0.5) * step,
        (Math.floor(i / w) + 0.7) * step,
      );
  });
}

// ---- Labels ----
// Labels keep their size and are drawn on every frame. Which ones fit is worked
// out less often, and labels fade in and out when that changes.
const KINDS = {
  country: ["12px " + FONT, "#ffffffb8", "#00000048", 2, "2px"],
  state: ["10.5px " + FONT, "#ffffffb0", "#00000048", 2, "1.2px"],
  sea: ["italic 11px " + FONT, "#ffffffa6", "#00000038", 2, "0.5px"],
  city: ["11px " + FONT, "#ffffff", "#000000a8", 2.6, "0px"],
};
const FADE = 180,
  CHOOSE = 120;
function setKind(kind) {
  const [font, fill, stroke, width, spacing] = KINDS[kind];
  labels.font = font;
  labels.fillStyle = fill;
  labels.strokeStyle = stroke;
  labels.lineWidth = width;
  labels.letterSpacing = spacing;
}
// Positions and widths never change, so work them out once.
const places = cities.map((c, i) => ({
  key: "city" + i,
  name: c[0],
  lat: c[1],
  lon: c[2],
  x: worldX(c[2]),
  y: worldY(c[1]),
}));
let stateNames = [];
// The labels on screen by key, each with its opacity.
const shownLabels = new Map();
function chooseLabels(z, origin) {
  const { W, H } = view,
    k = 2 ** z,
    size = 256 * k,
    small = innerWidth < 730,
    taken = [],
    chosen = new Map();
  const at = (item) => {
    const y = item.y * k - origin.y;
    if (y < -20 || y > H + 20) return null;
    let x = item.x * k - origin.x;
    x -= Math.round((x - W / 2) / size) * size;
    return x < -40 || x > W + 40 ? null : [x, y];
  };
  const free = (x, y, w, h) => {
    if (
      taken.some(
        (t) => Math.abs(t[0] - x) < t[2] + w && Math.abs(t[1] - y) < t[3] + h,
      )
    )
      return false;
    taken.push([x, y, w, h]);
    return true;
  };
  const half = (item) =>
    (item.half ||= labels.measureText(item.name).width / 2);
  const gapX = small ? 16 : 22,
    gapY = small ? 15 : 20,
    found = [];
  setKind("city");
  // Cities are sorted by population, so larger ones claim space first.
  for (const city of places) {
    const p = at(city);
    if (!p || !free(p[0], p[1] + 6, half(city) + gapX, 13 + gapY)) continue;
    found.push([city, p]);
    if (found.length > 220) break;
  }
  taken.length = 0;
  for (const [city, p] of found) {
    taken.push([p[0], p[1] + 4, city.half + 2, 14]);
    const t = frame.temp ? sampleAt(frame.temp, city.lat, city.lon) : NaN;
    chosen.set(city.key, {
      kind: "city",
      item: city,
      note: t === t ? format("temp", t) + "°" : "",
    });
  }
  const add = (kind, item) => {
    const p = at(item);
    if (p && free(p[0], p[1], half(item), 7))
      chosen.set(kind + (item.key || item.name), { kind, item, note: "" });
  };
  setKind("country");
  if (z < 8)
    for (const c of countries) {
      if (Math.sqrt(c.area) * k < 46) break;
      add("country", c);
    }
  setKind("state");
  if (z < 9)
    for (const s of stateNames) if (z > 3.8 + s.rank * 0.3) add("state", s);
  setKind("sea");
  for (const s of seas) if (z >= s.from - 0.5) add("sea", s);

  for (const [key, label] of shownLabels) label.on = chosen.has(key);
  for (const [key, next] of chosen) {
    const old = shownLabels.get(key);
    if (old) old.note = next.note;
    else shownLabels.set(key, { ...next, on: true, alpha: 0 });
  }
}
let chosenAt = 0,
  labelsDrawn = 0,
  labelFrame = 0;
function drawLabels(fresh) {
  cancelAnimationFrame(labelFrame);
  labelFrame = 0;
  const { W, H } = view,
    now = performance.now(),
    z = map.getZoom(),
    origin = viewOrigin(),
    k = 2 ** z,
    size = 256 * k;
  if (fresh || now - chosenAt > CHOOSE) {
    chooseLabels(z, origin);
    chosenAt = now;
  }
  // After a pause the first step must stay small, or labels would not fade.
  const step = instant.matches ? 1 : Math.min(now - labelsDrawn, 34) / FADE;
  labelsDrawn = now;
  labels.clearRect(0, 0, W, H);
  labels.textAlign = "center";
  labels.lineJoin = "round";
  let fading = false;
  for (const kind in KINDS) {
    setKind(kind);
    for (const [key, label] of shownLabels) {
      if (label.kind !== kind) continue;
      label.alpha = clamp(label.alpha + (label.on ? step : -step), 0, 1);
      if (!label.alpha) {
        if (!label.on) shownLabels.delete(key);
        continue;
      }
      if (label.alpha < 1 || !label.on) fading = true;
      const { item, note } = label,
        y = item.y * k - origin.y;
      let x = item.x * k - origin.x;
      x -= Math.round((x - W / 2) / size) * size;
      if (x < -99 || x > W + 99 || y < -20 || y > H + 20) continue;
      labels.globalAlpha = label.alpha;
      text(labels, item.name, x, y);
      if (note) text(labels, note, x, y + 13);
    }
  }
  labels.globalAlpha = 1;
  if (fading) labelFrame = requestAnimationFrame(() => drawLabels(false));
}

let vectors = null,
  particles = [];
function drawVectors() {
  vectors = null;
  if (!frame.wind) {
    flow.clearRect(0, 0, view.W, view.H);
    particles = [];
    return;
  }
  carryTrails();
  const step = 10,
    u = resample(frame.wind[0], step),
    v = resample(frame.wind[1], step);
  vectors = { u: u.out, v: v.out, w: u.w, h: u.h, step };
}
// Move the trails to the new view, so they do not start over on each redraw.
function carryTrails() {
  const from = drawnAt.get(flow);
  if (!from || (from.z === view.z && from.origin.equals(view.origin))) return;
  const s = 2 ** (view.z - from.z),
    x = from.origin.x * s - view.origin.x,
    y = from.origin.y * s - view.origin.y;
  flow.globalCompositeOperation = "copy";
  flow.drawImage(flow.canvas, x, y, view.W * s, view.H * s);
  flow.globalCompositeOperation = "source-over";
  for (const p of particles) {
    p.x = p.x * s + x;
    p.y = p.y * s + y;
    // Zooming out packs particles together. Respawn the surplus elsewhere.
    if (s < 1 && Math.random() > s * s) p.life = 0;
  }
}
let shown = true,
  previous = 0;
export function setParticles(on) {
  shown = on;
  flow.clearRect(0, 0, view.W, view.H);
}
function animate(now) {
  requestAnimationFrame(animate);
  const elapsed = now - previous;
  if (elapsed < 30) return;
  previous = now;
  if (!vectors || !shown) return;
  const { W, H } = view,
    { u, v, w, h, step } = vectors,
    dt = Math.min(elapsed, 60) / 1000;
  flow.globalCompositeOperation = "destination-in";
  flow.fillStyle = "rgba(0,0,0," + Math.exp(-dt * 3.2) + ")";
  flow.fillRect(0, 0, W, H);
  flow.globalCompositeOperation = "source-over";
  const count = Math.min(5200, (W * H) / (innerWidth < 730 ? 330 : 390)),
    dim = new Path2D(),
    bright = new Path2D();
  for (let i = 0; i < count; i++) {
    let p = particles[i];
    if (!p || p.life <= 0 || p.x < 0 || p.y < 0 || p.x >= W || p.y >= H)
      p = particles[i] = {
        x: Math.random() * W,
        y: Math.random() * H,
        life: 0.4 + Math.random() * 2.6,
      };
    p.life -= dt;
    const gx = clamp(p.x / step - 0.5, 0, w - 1.001),
      gy = clamp(p.y / step - 0.5, 0, h - 1.001),
      ix = Math.floor(gx),
      iy = Math.floor(gy),
      fx = gx - ix,
      fy = gy - iy,
      k = iy * w + ix;
    const at = (g) =>
      (g[k] * (1 - fx) + g[k + 1] * fx) * (1 - fy) +
      (g[k + w] * (1 - fx) + g[k + w + 1] * fx) * fy;
    const east = at(u),
      north = at(v),
      speed = Math.hypot(east, north);
    if (!(speed > 0.25)) {
      p.life = 0;
      continue;
    }
    // Compress the visual range so strong winds stay continuous lines.
    const move = (dt * 135) / (speed + 9),
      path = speed > 6 ? bright : dim;
    path.moveTo(p.x, p.y);
    p.x += east * move;
    p.y -= north * move;
    path.lineTo(p.x, p.y);
  }
  flow.lineWidth = 1.3;
  flow.strokeStyle = "#ffffff52";
  flow.stroke(dim);
  flow.strokeStyle = "#ffffff8c";
  flow.stroke(bright);
}
requestAnimationFrame(animate);

// ---- Following the map ----
// The base map and the labels are drawn on every frame. For the weather a move
// only transforms the finished canvases. A canvas is drawn again when it no
// longer covers the window or is scaled too far, one canvas per frame.
const painters = {
  heat: [heat, drawHeat],
  lines: [lines, drawLines],
  flow: [flow, drawVectors],
};
// The zoom and origin that each canvas was drawn for.
const drawnAt = new Map(),
  queue = new Set();
let moving = false,
  working = 0,
  rest;
function paintLayer(name) {
  const [pen, paint] = painters[name];
  if (pen === heat) keepOldHeat();
  paint();
  drawnAt.set(pen, { z: view.z, origin: view.origin });
  place(pen, viewOrigin());
}
// Fade from the last picture to the new one, so that new data and changes of
// resolution do not flash.
function keepOldHeat() {
  const from = drawnAt.get(heat);
  if (!from || instant.matches) return;
  const { canvas } = ghost;
  canvas.width = heat.canvas.width;
  canvas.height = heat.canvas.height;
  ghost.drawImage(heat.canvas, 0, 0);
  drawnAt.set(ghost, from);
  place(ghost, viewOrigin());
  for (const a of canvas.getAnimations()) a.cancel();
  canvas.animate({ opacity: [1, 0] }, { duration: 220 });
}
function place(pen, now) {
  const { z, origin } = drawnAt.get(pen),
    s = 2 ** (map.getZoom() - z);
  pen.canvas.style.transform = `translate(${origin.x * s - now.x}px,${origin.y * s - now.y}px) scale(${s})`;
}
function work() {
  working = 0;
  const [name] = queue;
  if (!name) return;
  queue.delete(name);
  paintLayer(name);
  if (queue.size) working = requestAnimationFrame(work);
}
function request(list) {
  for (const name of list) queue.add(name);
  working ||= requestAnimationFrame(work);
}
function aim(z, origin) {
  view.z = z;
  view.origin = origin;
}
export function draw() {
  moving = false;
  clearTimeout(rest);
  queue.clear();
  aim(map.getZoom(), viewOrigin());
  syncBase(map.getCenter(), view.z);
  for (const name in painters) paintLayer(name);
  drawLabels(true);
}
map.whenReady(() =>
  startBase(map.getCenter(), map.getZoom(), (names) => {
    stateNames = names.map((s) => ({
      ...s,
      name: s.name.toUpperCase(),
      x: worldX(s.lon),
      y: worldY(s.lat),
    }));
    drawLabels(true);
  }),
);
export function redrawWeather() {
  request(["heat", "flow", "lines"]);
  drawLabels(true);
}
let lastOrigin = null,
  lastZoom = 0;
export function follow() {
  const { W, H, pad } = view,
    zoom = map.getZoom(),
    now = viewOrigin(),
    s = 2 ** (zoom - view.z),
    x = view.origin.x * s - now.x,
    y = view.origin.y * s - now.y;
  clearTimeout(rest);
  // After a jump to another place nothing on the canvases can be reused.
  if (
    Math.abs(zoom - view.z) > 2.5 ||
    Math.abs(x) > W * 2 ||
    Math.abs(y) > H * 2
  )
    return draw();
  moving = true;
  syncBase(map.getCenter(), zoom);
  for (const [pen] of Object.values(painters)) place(pen, now);
  if (drawnAt.has(ghost)) place(ghost, now);
  drawLabels(false);
  const outward = zoom < lastZoom,
    step = lastOrigin && zoom === lastZoom ? now.subtract(lastOrigin) : null;
  lastOrigin = now;
  lastZoom = zoom;
  if (queue.size) return;
  const edge = pad * 0.5,
    bare = x > edge || y > edge || x + W * s < W - edge || y + H * s < H - edge;
  if (bare) {
    if (outward) {
      // Draw a wider area, because the next frames will show more of it.
      const z = Math.max(map.getMinZoom(), zoom - 0.5);
      aim(z, map.project(map.getCenter(), z).subtract([W / 2, H / 2]));
    } else {
      // Draw ahead in the direction of the drag.
      const ahead = (d) => Math.sign(d) * Math.min(Math.abs(d) * 6, pad * 0.5);
      aim(zoom, step ? now.add([ahead(step.x), ahead(step.y)]) : now);
    }
    request(["heat", "lines", "flow"]);
  } else if (Math.abs(zoom - view.z) > 0.6) {
    aim(zoom, now);
    request(["heat", "lines", "flow"]);
  }
}
// Draw the final view at full resolution once the map has come to rest.
export function settleView() {
  clearTimeout(rest);
  rest = setTimeout(() => {
    moving = false;
    aim(map.getZoom(), viewOrigin());
    request(["heat", "lines", "flow"]);
    drawLabels(true);
  }, 90);
}

const wrapLon = (x) => ((((x + 180) % 360) + 360) % 360) - 180;
const regions = new Intl.DisplayNames("en", { type: "region" });
export function placeName(lat, lon) {
  // Cities are sorted by population. Prefer the main city over its districts.
  let best = 0.13,
    city;
  for (const c of cities) {
    const dy = c[1] - lat;
    if (Math.abs(dy) > 0.4) continue;
    const d = dy ** 2 + (wrapLon(c[2] - lon) * Math.cos(lat * DEG)) ** 2;
    if (d < best) {
      best = d;
      city = c;
      if (d < 0.004) break;
    }
  }
  return city
    ? { name: city[0], country: regions.of(city[3]) }
    : { name: lat.toFixed(2) + ", " + wrapLon(lon).toFixed(2), country: "" };
}
export function searchCities(q) {
  q = q.trim().toLowerCase();
  if (!q) return [];
  return cities
    .filter((c) => c[0].toLowerCase().startsWith(q))
    .sort(
      (a, b) =>
        (a[0].length === q.length ? 0 : 1) - (b[0].length === q.length ? 0 : 1),
    )
    .slice(0, 6)
    .map((c) => ({
      name: c[0],
      country: regions.of(c[3]),
      lat: c[1],
      lon: c[2],
    }));
}
