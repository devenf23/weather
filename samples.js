// WeatherNext 3 has no map files, so the map interpolates a small grid of point forecasts.
import { request } from "./weather.js";
import { map, view } from "./render.js";
import { P, T, U, V } from "./layers.js";
import L from "leaflet";

const DEG = Math.PI / 180;
const extra = ["cloud_cover", P, "relative_humidity_2m"];
const pick = {
  [T]: (s) => s.t,
  // weather.js stores km/h with v pointing south.
  [U]: (s) => s.u / 3.6,
  [V]: (s) => -s.v / 3.6,
  precipitation: (s) => s.rain,
};
// WeatherNext 3 ends 15 days after its run starts. Shorter series are cut there.
export const LONGEST = 360;
export const SAMPLED = [...Object.keys(pick), ...extra];
let grid;

class SampleField {
  constructor(g, name, index) {
    const get = pick[name] || ((s) => s[name]);
    this.g = g;
    this.data = Float32Array.from(g.values, (s) => {
      const p = s[index];
      return p ? (get(p) ?? NaN) : NaN;
    });
  }
  // Catmull-Rom keeps the sparse grid smooth across cell edges.
  row(lat, lons, out, at) {
    const { n, m, step, corner, size } = this.g,
      { data } = this;
    const world = (size * (1 - Math.asinh(Math.tan(lat * DEG)) / Math.PI)) / 2;
    const y = (world - corner.y) / step;
    if (y < 0 || y > m - 1) return out.fill(NaN, at, at + lons.length);
    const iy = Math.min(Math.floor(y), m - 2),
      line = new Float32Array(n),
      wy = weights(y - iy);
    for (let i = 0; i < n; i++)
      for (let k = 0; k < 4; k++)
        line[i] += wy[k] * data[clamp(iy + k - 1, m) * n + i];
    for (let i = 0; i < lons.length; i++) {
      let x = ((lons[i] + 180) / 360) * size - corner.x;
      x = (((x % size) + size) % size) / step;
      if (x > n - 1) {
        out[at + i] = NaN;
        continue;
      }
      const ix = Math.min(Math.floor(x), n - 2),
        w = weights(x - ix);
      out[at + i] =
        w[0] * line[clamp(ix - 1, n)] +
        w[1] * line[ix] +
        w[2] * line[ix + 1] +
        w[3] * line[clamp(ix + 2, n)];
    }
  }
}
const clamp = (i, n) => Math.max(0, Math.min(n - 1, i));
function weights(f) {
  const f2 = f * f,
    f3 = f2 * f;
  return [
    (-f3 + 2 * f2 - f) / 2,
    (3 * f3 - 5 * f2 + 2) / 2,
    (-3 * f3 + 4 * f2 + f) / 2,
    (f3 - f2) / 2,
  ];
}
export async function loadSamples(start, current) {
  const { W, H } = view,
    zoom = map.getZoom(),
    size = 256 * 2 ** zoom,
    origin = map.project(map.getCenter(), zoom).subtract([W / 2, H / 2]);
  // Snap to world coordinates so a pan only needs newly visible rows or columns.
  // Samples closer than 0.18 degrees would only repeat the same model cell.
  const step =
    size /
    2 ** Math.min(11, Math.floor(Math.log2((10 * size) / Math.max(W, H))));
  const corner = L.point(
    Math.floor(origin.x / step) * step,
    Math.floor(origin.y / step) * step,
  );
  const n = Math.ceil((origin.x + W - corner.x) / step) + 1,
    m = Math.ceil((origin.y + H - corner.y) / step) + 1;
  const coords = Array.from({ length: n * m }, (_, i) =>
    map.unproject(corner.add([(i % n) * step, Math.floor(i / n) * step]), zoom),
  );
  const values = await request(coords, start, LONGEST, current, { extra });
  if (values) grid = { n, m, step, corner, size, values };
  return grid;
}
// How many hours every sample covers.
export const sampledHours = () =>
  grid ? Math.min(...grid.values.map((s) => s.length)) : 0;
export const sampledField = (name, index) =>
  grid && new SampleField(grid, name, index);
// Estimate an hourly series between samples when a point request is refused.
export function estimate(lat, lon) {
  if (!grid) return null;
  const out = new Float32Array(1);
  const at = (name, i) => {
    new SampleField(grid, name, i).row(lat, [lon], out, 0);
    return out[0];
  };
  const list = [];
  for (let i = 0; i <= LONGEST; i++) {
    const t = at(T, i);
    if (t !== t) break;
    const u = at(U, i),
      v = at(V, i);
    list.push({
      t,
      u: u * 3.6,
      v: -v * 3.6,
      speed: Math.hypot(u, v) * 3.6,
      rain: Math.max(0, at("precipitation", i)),
      clouds: at("cloud_cover", i),
      [P]: at(P, i),
    });
  }
  return list.length ? list : null;
}
