const prefix = "aero:wn3:";
const memory = new Map();
const hour = 3600000;
function read(key) {
  try {
    return JSON.parse(localStorage.getItem(prefix + key)) ?? memory.get(key);
  } catch {
    return memory.get(key);
  }
}
function save(key, value) {
  memory.set(key, value);
  if (memory.size > 400) memory.delete(memory.keys().next().value);
  const text = JSON.stringify(value);
  try {
    localStorage.setItem(prefix + key, text);
  } catch {
    // Storage is full. Drop the oldest samples so the cooldown still persists.
    prune(150);
    try {
      localStorage.setItem(prefix + key, text);
    } catch {}
  }
}
function prune(keep = 350) {
  try {
    const keys = Object.keys(localStorage).filter((k) =>
      k.startsWith(prefix + "data:"),
    );
    const entries = keys
      .map((k) => [k, read(k.slice(prefix.length))?.time || 0])
      .sort((a, b) => b[1] - a[1]);
    entries.forEach(([key, time], i) => {
      if (i >= keep || Date.now() - time > hour) localStorage.removeItem(key);
    });
  } catch {}
}
prune();
export function cooldown() {
  return Math.max(0, (read("until") || 0) - Date.now());
}
function rateLimit(res, reason) {
  const retry = res.headers.get("Retry-After");
  const delay = retry
    ? Number(retry) * 1000 || Date.parse(retry) - Date.now()
    : 0;
  const fallback = /daily|day limit/i.test(reason)
    ? 24 * hour - (Date.now() % (24 * hour)) + 5000
    : /hour/i.test(reason)
      ? hour - (Date.now() % hour) + 5000
      : 65000;
  save("until", Date.now() + Math.max(1000, delay > 0 ? delay : fallback));
}
function decode(h, start, last, extra) {
  const offset = h.time.indexOf(start / 1000);
  if (offset < 0 || offset + last >= h.time.length) return;
  const series = [];
  for (let k = offset; k <= offset + last; k++) {
    const t = h.temperature_2m[k],
      speed = h.wind_speed_10m[k],
      angle = h.wind_direction_10m[k];
    if (t == null || speed == null || angle == null) {
      // The most recent model run may end before the final calendar midnight.
      if (last > 143 && series.length >= 24) break;
      return;
    }
    const a = (angle * Math.PI) / 180;
    series.push({
      t,
      speed,
      u: -speed * Math.sin(a),
      v: speed * Math.cos(a),
      rain: h.precipitation[k],
      rainfall: h.rain?.[k],
      code: h.weather_code?.[k],
      clouds: h.cloud_cover?.[k],
      ...Object.fromEntries(extra.map((name) => [name, h[name]?.[k]])),
    });
  }
  return series;
}
let pending = Promise.resolve();
// "extra" adds hourly variables to each sample. "days" overrides the horizon.
export function request(
  coords,
  start,
  last,
  current,
  { extra = [], days = last > 143 ? 16 : 6 } = {},
) {
  const conditions = coords.length === 1 && last > 143;
  // Serialize batches so overlapping pans share cached samples and one cooldown.
  const job = pending.then(async () => {
    if (!current()) return;
    const keys = coords.map((p) =>
      [
        Math.max(-85, Math.min(85, p.lat)).toFixed(4),
        p.wrap().lng.toFixed(4),
      ].join(","),
    );
    const values = new Map();
    const missing = [];
    for (const key of new Set(keys)) {
      const hit = read("data:" + key);
      const series =
        hit &&
        (!conditions || hit.h.weather_code) &&
        extra.every((name) => hit.h[name]) &&
        Date.now() - hit.time < hour &&
        decode(hit.h, start, last, extra);
      if (series) values.set(key, series);
      else missing.push(key);
    }
    if (missing.length) {
      if (cooldown()) throw Error("Rate limited");
      prune();
      const url = new URL("https://ensemble-api.open-meteo.com/v1/ensemble");
      url.search = new URLSearchParams({
        latitude: missing.map((k) => k.split(",")[0]),
        longitude: missing.map((k) => k.split(",")[1]),
        hourly: [
          ...new Set([
            ...["temperature_2m", "wind_speed_10m", "wind_direction_10m"],
            "precipitation",
            ...(conditions ? ["weather_code", "cloud_cover", "rain"] : []),
            ...extra,
          ]),
        ].join(","),
        models: "google_weathernext3_ensemble_mean",
        forecast_days: days,
        timeformat: "unixtime",
        cell_selection: "nearest",
      });
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (res.status === 429) {
        rateLimit(res, await res.text());
        throw Error("Rate limited");
      }
      if (!res.ok) throw Error("Weather service " + res.status);
      const data = [await res.json()].flat();
      missing.forEach((key, i) => {
        const h = data[i]?.hourly;
        const series = h && decode(h, start, last, extra);
        if (!series) throw Error("Forecast unavailable");
        values.set(key, series);
        save("data:" + key, { time: Date.now(), h });
      });
    }
    return keys.map((k) => values.get(k));
  });
  pending = job.catch(() => {});
  return job;
}
