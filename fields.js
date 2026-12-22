// Full-resolution map fields from Open-Meteo's public S3 bucket.
// Each file holds one time step. HTTP range requests fetch only the region in view.
import {
  BrowserBlockCache,
  LruBlockCache,
  OmDataType,
  OmHttpBackend,
} from "@openmeteo/file-reader";

const BASE = "https://openmeteo.s3.amazonaws.com/data_spatial/";
const H = 3600000;
const regular = (nx, ny, lat0, dy, lon0 = -180) => ({
  nx,
  ny,
  lat0,
  dy,
  lon0,
  dx: 360 / nx,
});
export const SOURCES = {
  ecmwf_ifs: { gauss: 1280 },
  ecmwf_ifs025: regular(1440, 721, -90, 0.25),
  ecmwf_wam025: regular(1440, 721, -90, 0.25),
  ncep_gfs013: regular(3072, 1536, (-0.11714935 * 1535) / 2, 0.11714935),
  ncep_gfs025: regular(1440, 721, -90, 0.25),
};
const clamp = (v, min, max) => Math.max(min, Math.min(v, max));
const mod = (v, n) => ((v % n) + n) % n;

const cache =
  typeof caches === "undefined"
    ? new LruBlockCache(65536, 1024)
    : new BrowserBlockCache({
        cacheName: "aero-fields",
        blockSize: 65536,
        memCacheTtlMs: 20000,
        maxBytes: 250e6,
        maxConcurrentFetches: 12,
      });

const runPath = (ms) => {
  const iso = new Date(ms).toISOString();
  return (
    iso.slice(0, 10).replaceAll("-", "/") +
    "/" +
    iso.slice(11, 16).replace(":", "") +
    "Z/"
  );
};
async function steps(source, file) {
  const res = await fetch(BASE + source + "/" + file, {
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw Error("Map data " + res.status);
  const meta = await res.json();
  const run = Date.parse(meta.reference_time);
  const dir = BASE + source + "/" + runPath(run);
  const times = meta.valid_times.map((t) => Date.parse(t));
  return {
    run,
    list: times.map((time, i) => ({
      time,
      hours: (time - (times[i - 1] ?? run)) / H || 1,
      url:
        dir +
        new Date(time).toISOString().slice(0, 16).replace(":", "") +
        ".om",
    })),
  };
}
const catalogs = new Map();
// ECMWF's 06 and 18 UTC runs are short, so the previous run supplies later days.
export function catalog(source) {
  const hit = catalogs.get(source);
  if (hit && Date.now() - hit.at < H / 4) return hit.job;
  const job = steps(source, "latest.json").then(async ({ run, list }) => {
    const end = list.at(-1).time;
    if (end - run < 9 * 24 * H)
      try {
        const old = await steps(source, runPath(run - 6 * H) + "meta.json");
        list.push(...old.list.filter((s) => s.time > end));
      } catch {}
    return { run, list };
  });
  catalogs.set(source, { at: Date.now(), job });
  job.catch(() => catalogs.delete(source));
  return job;
}
// The last time that every listed source can show.
export async function lastTime(sources) {
  const lists = await Promise.all(sources.map(catalog));
  return Math.min(...lists.map(({ list }) => list.at(-1).time));
}
export async function stepAt(source, time) {
  const { list } = await catalog(source);
  let best = list[0];
  for (const s of list)
    if (Math.abs(s.time - time) < Math.abs(best.time - time)) best = s;
  if (Math.abs(best.time - time) > 6 * H)
    throw Error("Outside this model's forecast");
  return best;
}

const readers = new Map(),
  childIndex = new Map();
function open(url) {
  let job = readers.get(url);
  if (!job) {
    job = new OmHttpBackend({ url }).asCachedReader(cache);
    readers.set(url, job);
    job.catch(() => readers.delete(url));
    if (readers.size > 24) {
      const [key, old] = readers.entries().next().value;
      readers.delete(key);
      old.then((r) => setTimeout(() => r.dispose(), 60000)).catch(() => {});
    }
  }
  return job;
}
async function variable(source, url, name) {
  const root = await open(url),
    key = source + name,
    guess = childIndex.get(key);
  // Files of one model share their variable order. Verify the remembered slot.
  if (guess != null && guess < root.numberOfChildren()) {
    const child = await root.getChild(guess);
    if (child?.getName() === name) return child;
    child?.dispose();
  }
  const n = root.numberOfChildren();
  const all = await Promise.all(
    Array.from({ length: n }, (_, i) => root.getChild(i)),
  );
  let found;
  all.forEach((child, i) => {
    const label = child?.getName();
    if (label) childIndex.set(source + label, i);
    if (label === name) found = child;
    else child?.dispose();
  });
  if (!found) throw Error("Layer unavailable in this model");
  return found;
}
const read = (child, ranges) =>
  child.read({
    type: OmDataType.FloatArray,
    ranges: ranges.map(([start, end]) => ({ start, end })),
    ioSizeMax: 524288n,
    ioSizeMerge: 65536n,
    prefetchConcurrency: 12,
  });

// Bilinear mix that ignores missing corners, such as land in the wave model.
function mix(a, b, c, d, fx, fy) {
  const v = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  if (v === v) return v;
  let sum = 0,
    weight = 0;
  const add = (p, w) => {
    if (p === p) {
      sum += p * w;
      weight += w;
    }
  };
  add(a, (1 - fx) * (1 - fy));
  add(b, fx * (1 - fy));
  add(c, (1 - fx) * fy);
  add(d, fx * fy);
  return weight >= 0.5 ? sum / weight : NaN;
}

class RegularField {
  constructor(grid, data, x0, y0, w, h) {
    Object.assign(this, { grid, data, x0, y0, w, h });
  }
  covers(b) {
    const { dx, dy, lon0, lat0, nx } = this.grid;
    const top = Math.min((b.north - lat0) / dy, this.grid.ny - 1),
      bottom = Math.max((b.south - lat0) / dy, 0);
    if (bottom < this.y0 || top > this.y0 + this.h - 1) return false;
    if (this.w > nx) return true;
    const left = mod((b.west - lon0) / dx - this.x0, nx);
    return left + (b.east - b.west) / dx <= this.w - 1;
  }
  row(lat, lons, out, at) {
    const { grid, data, w, h } = this;
    const raw = (lat - grid.lat0) / grid.dy - this.y0;
    if (raw < -0.5 || raw > h - 0.5) return out.fill(NaN, at, at + lons.length);
    const y = clamp(raw, 0, h - 1.0001),
      iy = Math.floor(y),
      fy = y - iy,
      a = iy * w,
      b = a + w;
    for (let i = 0; i < lons.length; i++) {
      const x = mod((lons[i] - grid.lon0) / grid.dx - this.x0, grid.nx),
        ix = Math.floor(x);
      if (ix > w - 2) {
        out[at + i] = NaN;
        continue;
      }
      out[at + i] = mix(
        data[a + ix],
        data[a + ix + 1],
        data[b + ix],
        data[b + ix + 1],
        x - ix,
        fy,
      );
    }
  }
}

const N = 1280,
  STEP = 180 / 2560.5,
  TOTAL = 6599680;
const rowSize = (y) => (y < N ? 20 + 4 * y : 20 + 4 * (2 * N - 1 - y));
const rowStart = (y) =>
  y <= N
    ? 2 * y * y + 18 * y
    : TOTAL - (2 * (2 * N - y) ** 2 + 18 * (2 * N - y));
const gaussRow = (lat) => N - 0.5 - lat / STEP;
// ECMWF's octahedral grid: every latitude row has its own number of points.
class GaussField {
  constructor(data, y0, y1) {
    Object.assign(this, { data, y0, y1, offset: rowStart(y0) });
  }
  covers(b) {
    return (
      Math.max(gaussRow(b.north), 0) >= this.y0 &&
      Math.min(gaussRow(b.south), 2 * N - 1) <= this.y1
    );
  }
  row(lat, lons, out, at) {
    const raw = gaussRow(lat);
    if (raw < this.y0 - 0.5 || raw > this.y1 + 0.5)
      return out.fill(NaN, at, at + lons.length);
    const y = clamp(raw, this.y0, this.y1 - 0.0001),
      iy = Math.floor(y),
      fy = y - iy,
      n0 = rowSize(iy),
      n1 = rowSize(iy + 1),
      s0 = rowStart(iy) - this.offset,
      s1 = rowStart(iy + 1) - this.offset,
      { data } = this;
    for (let i = 0; i < lons.length; i++) {
      const turn = mod(lons[i], 360) / 360,
        x0 = turn * n0,
        x1 = turn * n1,
        i0 = Math.floor(x0),
        i1 = Math.floor(x1),
        a = data[s0 + (i0 % n0)],
        b = data[s0 + ((i0 + 1) % n0)],
        c = data[s1 + (i1 % n1)],
        d = data[s1 + ((i1 + 1) % n1)];
      out[at + i] =
        (a + (b - a) * (x0 - i0)) * (1 - fy) + (c + (d - c) * (x1 - i1)) * fy;
    }
  }
}

async function fetchField(source, name, url, b) {
  const spec = SOURCES[source],
    child = await variable(source, url, name);
  const padLat = (b.north - b.south) * 0.12,
    padLon = (b.east - b.west) * 0.12;
  try {
    if (spec.gauss) {
      const y0 = clamp(Math.floor(gaussRow(b.north + padLat)), 0, 2 * N - 2),
        y1 = clamp(Math.ceil(gaussRow(b.south - padLat)), y0 + 1, 2 * N - 1);
      const data = await read(child, [
        [0, 1],
        [rowStart(y0), rowStart(y1 + 1)],
      ]);
      return new GaussField(data, y0, y1);
    }
    const { nx, ny, lat0, dy, lon0, dx } = spec;
    const y0 = clamp(Math.floor((b.south - padLat - lat0) / dy), 0, ny - 2),
      y1 = clamp(Math.ceil((b.north + padLat - lat0) / dy), y0 + 1, ny - 1),
      h = y1 - y0 + 1;
    let x0 = Math.floor((b.west - padLon - lon0) / dx),
      w = Math.ceil((b.east + padLon - lon0) / dx) - x0 + 1;
    if (w >= nx) {
      x0 = 0;
      w = nx + 1;
    }
    x0 = mod(x0, nx);
    // Split reads at the antimeridian, then stitch them into one array.
    const parts = [];
    for (let x = x0; x < x0 + w;) {
      const from = x % nx,
        size = Math.min(nx - from, x0 + w - x);
      parts.push({ from, size, at: x - x0 });
      x += size;
    }
    const chunks = await Promise.all(
      parts.map((p) =>
        read(child, [
          [y0, y1 + 1],
          [p.from, p.from + p.size],
        ]),
      ),
    );
    if (parts.length === 1)
      return new RegularField(spec, chunks[0], x0, y0, w, h);
    const data = new Float32Array(w * h);
    parts.forEach((p, k) => {
      for (let y = 0; y < h; y++)
        data.set(
          chunks[k].subarray(y * p.size, (y + 1) * p.size),
          y * w + p.at,
        );
    });
    return new RegularField(spec, data, x0, y0, w, h);
  } finally {
    child.dispose();
  }
}

// Turn a "coming from" direction field into unit east and north components.
export function direction(field) {
  const make = (fn) =>
    Object.assign(Object.create(RegularField.prototype), field, {
      data: field.data.map((d) => -fn((d * Math.PI) / 180)),
    });
  return [make(Math.sin), make(Math.cos)];
}

const loaded = [];
// Returns a field covering the bounds, reusing any earlier read that already does.
export async function load(source, name, time, bounds) {
  const step = await stepAt(source, time),
    key = step.url + "#" + name;
  const hit = loaded.find((e) => e.key === key && e.field.covers(bounds));
  if (hit) {
    loaded.splice(loaded.indexOf(hit), 1);
    loaded.push(hit);
    return { field: hit.field, step };
  }
  const field = await fetchField(source, name, step.url, bounds);
  // Some models publish pressure in Pa and others in hPa.
  if (name === "pressure_msl") {
    const { data } = field;
    if (data[data.length >> 1] > 5000)
      for (let i = 0; i < data.length; i++) data[i] /= 100;
  }
  loaded.push({ key, field });
  let floats = loaded.reduce((n, e) => n + e.field.data.length, 0);
  while (floats > 32e6 && loaded.length > 1)
    floats -= loaded.shift().field.data.length;
  return { field, step };
}
