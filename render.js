// Draws weather, cartography, labels and particles on canvases above Leaflet.
import L from "leaflet";
import { mesh, feature } from "topojson-client";
import world from "world-atlas/countries-50m.json";
import cities from "./cities.json";
import { LAYERS, format, table } from "./layers.js";

const $ = (s) => document.querySelector(s);
const names = ["heat", "lines", "flow", "labels"];
const [heat, lines, flow, labels] = names.map((id) =>
  $("#" + id).getContext("2d"),
);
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
  maxZoom: 11,
  doubleClickZoom: false,
});

// ---- Smooth zoom ----
// Every input sets a target zoom. Each frame moves part of the way there while
// the place under the pointer stays still.
const PER_LEVEL = 90;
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
  zooming = { goal, point, anchor, last: performance.now() };
  map._moveStart(true, false);
  zooming.frame = requestAnimationFrame(zoomStep);
}
function zoomStep(now) {
  const { goal, point, anchor, last } = zooming,
    left = goal - map.getZoom(),
    dt = clamp(now - last, 4, 50),
    done = instant.matches || Math.abs(left) < 0.004,
    zoom = done ? goal : goal - left * Math.exp(-dt / 75);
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

// Cut lines at the antimeridian and drop the seam itself.
function split(line) {
  const parts = [[line[0]]];
  for (let i = 1; i < line.length; i++) {
    const [a] = line[i - 1],
      [b] = line[i];
    if (Math.abs(a - b) > 180 || (Math.abs(a) > 179.98 && Math.abs(b) > 179.98))
      parts.push([]);
    parts.at(-1).push(line[i]);
  }
  return parts.filter((p) => p.length > 1);
}
function outline(topology) {
  const { countries } = topology.objects;
  const pack = (test) =>
    mesh(topology, countries, test)
      .coordinates.flatMap(split)
      .map((line) => {
        const xy = new Float32Array(line.length * 2);
        const box = [Infinity, Infinity, -Infinity, -Infinity];
        line.forEach(([lon, lat], i) => {
          const x = (xy[2 * i] = worldX(lon)),
            y = (xy[2 * i + 1] = worldY(lat));
          box[0] = Math.min(box[0], x);
          box[1] = Math.min(box[1], y);
          box[2] = Math.max(box[2], x);
          box[3] = Math.max(box[3], y);
        });
        return { xy, box };
      });
  return { coast: pack((a, b) => a === b), border: pack((a, b) => a !== b) };
}
let shapes = outline(world),
  detailed = false;
function refine() {
  if (detailed) return;
  detailed = true;
  import("world-atlas/countries-10m.json")
    .then((m) => {
      shapes = outline(m.default);
      request(["lines"]);
    })
    .catch(() => (detailed = false));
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
    return { name: f.properties.name.toUpperCase(), ...best };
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
];

function drawLines() {
  const { W, H, origin, z } = view,
    k = 2 ** z;
  lines.clearRect(0, 0, W, H);
  if (z >= 6.5) refine();
  const box = [
    origin.x / k,
    origin.y / k,
    (origin.x + W) / k,
    (origin.y + H) / k,
  ];
  const trace = (list) => {
    const path = new Path2D();
    for (
      let turn = Math.floor(box[0] / 256);
      turn <= Math.floor(box[2] / 256);
      turn++
    ) {
      const shift = 256 * turn;
      for (const { xy, box: b } of list) {
        if (
          b[2] + shift < box[0] ||
          b[0] + shift > box[2] ||
          b[3] < box[1] ||
          b[1] > box[3]
        )
          continue;
        let px = Infinity,
          py = Infinity;
        for (let i = 0; i < xy.length; i += 2) {
          const x = (xy[i] + shift) * k - origin.x,
            y = xy[i + 1] * k - origin.y;
          if (!i) path.moveTo(x, y);
          // Skip points closer than half a pixel to the last one.
          else if (
            Math.abs(x - px) + Math.abs(y - py) > 0.6 ||
            i === xy.length - 2
          )
            path.lineTo(x, y);
          else continue;
          px = x;
          py = y;
        }
      }
    }
    return path;
  };
  const coast = trace(shapes.coast),
    border = trace(shapes.border);
  lines.lineJoin = "round";
  lines.strokeStyle = "#0000002b";
  lines.lineWidth = 4.5;
  lines.stroke(coast);
  lines.strokeStyle = "#141c14bd";
  lines.lineWidth = 1.5;
  lines.stroke(coast);
  lines.strokeStyle = "#1a241a99";
  lines.lineWidth = 1;
  lines.stroke(border);
}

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
  labels.strokeStyle = "#ffffffb0";
  labels.lineWidth = 1.1;
  labels.stroke(path);
  labels.strokeStyle = "#000000a0";
  labels.lineWidth = 2.6;
  labels.font = "600 10px " + FONT;
  for (const t of tags) text(format("pressure", t.text), t.x, t.y + 3);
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
      labels.font = "700 22px " + FONT;
      text(max ? "H" : "L", x, y);
      labels.font = "600 11px " + FONT;
      text(format("pressure", v), x, y + 14);
    }
}
// Positions and widths never change, so work them out once.
const places = cities.map((c) => ({
  c,
  x: worldX(c[2]),
  y: worldY(c[1]),
  half: 0,
}));
function text(s, x, y) {
  labels.strokeText(s, x, y);
  labels.fillText(s, x, y);
}
function drawLabels() {
  const { W, H, origin, z } = view,
    k = 2 ** z,
    size = 256 * k,
    small = innerWidth < 730;
  labels.clearRect(0, 0, W, H);
  labels.textAlign = "center";
  labels.lineJoin = "round";
  const at = (wx, wy) => {
    const y = wy * k - origin.y;
    if (y < -20 || y > H + 20) return null;
    let x = wx * k - origin.x;
    x -= Math.round((x - W / 2) / size) * size;
    return x < -40 || x > W + 40 ? null : [x, y];
  };
  const place = (lat, lon) => at(worldX(lon), worldY(lat));
  if (frame.layer === "rain" && frame.extra) {
    const step = 16,
      { out, w } = resample(frame.extra, step);
    labels.fillStyle = "#ffffffd9";
    labels.font = "11px " + FONT;
    out.forEach((v, i) => {
      if (v * frame.extraFactor > 0.2)
        labels.fillText(
          "✱",
          ((i % w) + 0.5) * step,
          (Math.floor(i / w) + 0.7) * step,
        );
    });
  }
  const outlined = (fill, stroke, width) => {
    labels.fillStyle = fill;
    labels.strokeStyle = stroke;
    labels.lineWidth = width;
  };
  outlined("#ffffff", "#00000080", 2.5);
  if (frame.pressure) {
    isobars(frame.pressure);
    outlined("#ffffff", "#00000080", 2.5);
  }
  const taken = [];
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
  const cityList = [];
  const gapX = small ? 16 : 22,
    gapY = small ? 15 : 20;
  labels.font = "11px " + FONT;
  // Cities are sorted by population, so larger ones claim space first.
  for (const city of places) {
    const p = at(city.x, city.y);
    if (!p) continue;
    const w = (city.half ||= labels.measureText(city.c[0]).width / 2);
    if (free(p[0], p[1] + 6, w + gapX, 13 + gapY)) cityList.push([city, p]);
    if (cityList.length > 220) break;
  }
  taken.length = 0;
  for (const [{ half }, p] of cityList)
    taken.push([p[0], p[1] + 4, half + 2, 14]);
  labels.letterSpacing = "2px";
  if (z < 8) {
    labels.font = "12px " + FONT;
    outlined("#ffffff9c", "#00000038", 2);
    for (const c of countries) {
      if (Math.sqrt(c.area) * k < 46) break;
      const p = place(c.lat, c.lon);
      if (p && free(p[0], p[1], labels.measureText(c.name).width / 2, 7))
        text(c.name, ...p);
    }
  }
  labels.letterSpacing = "0.5px";
  labels.font = "italic 11px " + FONT;
  outlined("#ffffffa6", "#00000038", 2);
  for (const [name, lat, lon, from] of seas) {
    if (z < from - 0.5) continue;
    const p = place(lat, lon);
    if (p && free(p[0], p[1], labels.measureText(name).width / 2, 7))
      text(name, ...p);
  }
  labels.letterSpacing = "0px";
  labels.font = "11px " + FONT;
  outlined("#fff", "#000000a8", 2.6);
  for (const [{ c }, [x, y]] of cityList) {
    text(c[0], x, y);
    const t = frame.temp ? sampleAt(frame.temp, c[1], c[2]) : NaN;
    if (t === t) text(format("temp", t) + "°", x, y + 13);
  }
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
// A move only transforms the finished canvases. A canvas is drawn again when it
// no longer covers the window or is scaled too far, one canvas per frame.
const painters = {
  heat: [heat, drawHeat],
  lines: [lines, drawLines],
  flow: [flow, drawVectors],
  labels: [labels, drawLabels],
};
// The zoom and origin that each canvas was drawn for.
const drawnAt = new Map(),
  queue = new Set();
let moving = false,
  working = 0,
  rest;
function paintLayer(name) {
  const [pen, paint] = painters[name];
  paint();
  drawnAt.set(pen, { z: view.z, origin: view.origin });
  place(pen, viewOrigin());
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
  for (const name in painters) paintLayer(name);
}
export function redrawWeather() {
  // Fields arrive one by one. Cartography only depends on the view.
  request(["heat", "flow", "labels"]);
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
  for (const [pen] of Object.values(painters)) place(pen, now);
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
    request(["heat", "lines", "labels", "flow"]);
  } else if (Math.abs(zoom - view.z) > 0.6) {
    aim(zoom, now);
    request(["lines", "labels", "heat", "flow"]);
  }
}
// Draw the final view at full resolution once the map has come to rest.
export function settleView() {
  clearTimeout(rest);
  rest = setTimeout(() => {
    moving = false;
    aim(map.getZoom(), viewOrigin());
    request(["heat", "lines", "labels", "flow"]);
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
