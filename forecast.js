// Point forecasts: requests, the hourly table, the meteogram and weather icons.
import { request } from "./weather.js";
import { LONGEST, estimate } from "./samples.js";
import { P, css, format, unit } from "./layers.js";
import L from "leaflet";

const H = 3600000,
  DEG = Math.PI / 180;
const API = "https://api.open-meteo.com/v1/forecast";
const hourly = {
  t: "temperature_2m",
  feels: "apparent_temperature",
  rain: "precipitation",
  snow: "snowfall",
  code: "weather_code",
  cloud: "cloud_cover",
  pressure: "pressure_msl",
  wind: "wind_speed_10m",
  gust: "wind_gusts_10m",
  dir: "wind_direction_10m",
};
// Models in the comparison, in Windy's order: global first, then regional.
// Regional models return nothing outside their area and are left out there.
export const COMPARED = {
  ecmwf: ["ECMWF", "9km", "ecmwf_ifs"],
  gfs: ["GFS", "13km", "gfs_global"],
  wn3: ["WeatherNext 3", "AI"],
  aifs: ["ECMWF AIFS", "AI 25km", "ecmwf_aifs025_single"],
  aigfs: ["AIGFS", "AI 25km", "ncep_aigfs025"],
  icon: ["ICON", "11km", "icon_global"],
  gem: ["GEM", "15km", "gem_global"],
  ukmo: ["UKMO", "10km", "ukmo_global_deterministic_10km"],
  arpege: ["ARPEGE", "25km", "meteofrance_arpege_world"],
  jma: ["JMA", "55km", "jma_gsm"],
  iconeu: ["ICON-EU", "7km", "icon_eu"],
  icond2: ["ICON-D2", "2km", "icon_d2"],
  arome: ["AROME-HD", "1.5km", "meteofrance_arome_france_hd"],
  ukv: ["UKV", "2km", "ukmo_uk_deterministic_2km"],
  hrrr: ["HRRR", "3km", "ncep_hrrr_conus"],
  nbm: ["NBM", "3km", "ncep_nbm_conus"],
  hrdps: ["HRDPS", "2.5km", "gem_hrdps_continental"],
  msm: ["JMA MSM", "5km", "jma_msm"],
};
// Where Open-Meteo reports the newest run of each model.
const RUNS = {
  ecmwf: "ecmwf_ifs",
  gfs: "ncep_gfs013",
  wn3: "google_weathernext3_ensemble_mean",
  aifs: "ecmwf_aifs025_single",
  aigfs: "ncep_aigfs025",
  icon: "dwd_icon",
  gem: "cmc_gem_gdps_15km",
  ukmo: "ukmo_global_deterministic_10km",
  arpege: "meteofrance_arpege_world025",
  jma: "jma_gsm",
  iconeu: "dwd_icon_eu",
  icond2: "dwd_icon_d2",
  arome: "meteofrance_arome_france_hd",
  ukv: "ukmo_uk_deterministic_2km",
  hrrr: "ncep_hrrr_conus",
  nbm: "ncep_nbm_conus",
  hrdps: "cmc_gem_hrdps",
  msm: "jma_msm",
};
// When the newest run of a model started and became available, or null.
async function lastUpdate(id) {
  const host = id === "wn3" ? "ensemble-api" : "api";
  try {
    const res = await fetch(
      `https://${host}.open-meteo.com/data/${RUNS[id]}/static/meta.json`,
      { cache: "no-cache", signal: AbortSignal.timeout(20000) },
    );
    const d = await res.json(),
      at = d.last_run_availability_time * 1000,
      run = d.last_run_initialisation_time * 1000;
    return at && run ? { at, run } : null;
  } catch {
    return null;
  }
}
const cache = new Map();
function remember(key, result) {
  cache.set(key, result);
  if (cache.size > 40) cache.delete(cache.keys().next().value);
  return result;
}
export async function pointForecast(model, lat, lon, start) {
  const key = [model, lat.toFixed(3), lon.toFixed(3), start].join();
  const hit = cache.get(key);
  if (hit) return hit;
  if (model === "wn3") {
    const result = await weatherNext(lat, lon, start);
    return result.estimated ? result : remember(key, result);
  }
  const name = COMPARED[model][2],
    { offset, series } = await download([name], lat, lon, start);
  if (!series[name].length) throw Error("Forecast unavailable");
  return remember(key, { hours: series[name], offset, lat, lon });
}
// Forecasts from every model for one point. One request returns them all.
// WeatherNext 3 comes from another service, so its failure does not stop the rest.
export async function compareForecasts(lat, lon, start) {
  const key = ["all", lat.toFixed(3), lon.toFixed(3), start].join();
  const hit = cache.get(key);
  if (hit) return hit;
  const names = Object.values(COMPARED).flatMap((m) => m[2] || []);
  const [all, wn3] = await Promise.all([
    download(names, lat, lon, start),
    pointForecast("wn3", lat, lon, start).catch(() => null),
  ]);
  const models = Object.entries(COMPARED).flatMap(([id, [name, note, api]]) => {
    const hours = api ? all.series[api] : wn3?.hours || [];
    if (api && !hours.length) return [];
    const estimated = !api && !!wn3?.estimated;
    // Asked together with the forecast, so the time belongs to this data. The
    // tables do not wait for it.
    const update = lastUpdate(id);
    return {
      id,
      name,
      note,
      hours,
      estimated,
      update,
      offset: all.offset,
      lat,
      lon,
    };
  });
  const complete = wn3 && !wn3.estimated;
  return complete ? remember(key, models) : models;
}
async function download(models, lat, lon, start) {
  const url = new URL(API);
  url.search = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    hourly: Object.values(hourly).join(),
    models: models.join(),
    wind_speed_unit: "ms",
    timeformat: "unixtime",
    timezone: "auto",
    forecast_days: 16,
  });
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok)
    throw Error(
      res.status === 429
        ? "Forecast request limit reached. Try again in a minute."
        : "Forecast service " + res.status,
    );
  const d = await res.json(),
    series = {};
  for (const model of models) {
    // Names carry the model only when a request asks for several.
    const suffix = models.length > 1 ? "_" + model : "";
    const lists = Object.entries(hourly).map(([key, name]) => [
      key,
      d.hourly[name + suffix] || [],
    ]);
    series[model] = d.hourly.time
      .map((s, i) => ({
        time: s * 1000,
        ...Object.fromEntries(lists.map(([key, list]) => [key, list[i]])),
      }))
      .filter((p) => p.time >= start - 2 * H && p.t != null);
  }
  return { offset: d.utc_offset_seconds * 1000, series };
}
async function weatherNext(lat, lon, start) {
  let series,
    estimated = false;
  try {
    [series] = await request([L.latLng(lat, lon)], start, LONGEST, () => true, {
      extra: ["apparent_temperature", P, "snowfall"],
    });
  } catch (err) {
    series = estimate(lat, lon);
    if (!series) throw err;
    estimated = true;
  }
  return {
    estimated,
    lat,
    lon,
    offset: -new Date(start).getTimezoneOffset() * 60000,
    device: true,
    hours: series.map((p, i) => ({
      time: start + i * H,
      t: p.t,
      feels: p.apparent_temperature,
      rain: p.rain,
      snow: p.snowfall,
      code: p.code,
      cloud: p.clouds,
      pressure: p[P],
      wind: p.speed / 3.6,
      dir: (Math.atan2(-p.u, p.v) / DEG + 360) % 360,
    })),
  };
}

export function sunUp(time, lat, lon) {
  const d = new Date(time),
    n = (time - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400000,
    tilt = 0.409 * Math.sin((2 * Math.PI * (n - 81)) / 365.25),
    angle = ((d.getUTCHours() + d.getUTCMinutes() / 60 - 12) * 15 + lon) * DEG;
  return (
    Math.sin(lat * DEG) * Math.sin(tilt) +
      Math.cos(lat * DEG) * Math.cos(tilt) * Math.cos(angle) >
    -0.01
  );
}
export function weatherIcon(p, lat, lon, size = 26) {
  const light = sunUp(p.time, lat, lon);
  const code =
    p.code ?? (p.rain > 0.1 ? 61 : p.cloud > 75 ? 3 : p.cloud > 25 ? 2 : 0);
  const snow = (code >= 71 && code <= 77) || code === 85 || code === 86,
    storm = code >= 95,
    // The same limit as for the rain number in the tables.
    pour = storm && (p.total ?? p.rain) >= 0.05,
    fog = code === 45 || code === 48,
    wet = code >= 51 && !snow,
    open = code < 3 || (code >= 80 && code <= 86);
  const label = storm
    ? pour
      ? "Thunderstorm with rain"
      : "Thunderstorm"
    : snow
      ? "Snow"
      : fog
        ? "Fog"
        : wet
          ? "Rain"
          : code === 3
            ? "Cloudy"
            : code > 0
              ? "Partly cloudy"
              : light
                ? "Sunny"
                : "Clear";
  let art = "";
  if (open)
    art += `<g transform="${code === 0 ? "translate(16 15)" : "translate(12 10) scale(.8)"}">${
      light
        ? '<circle r="7" fill="#ffc21f"/>' +
          [0, 45, 90, 135, 180, 225, 270, 315]
            .map(
              (a) =>
                `<path d="M0-9.4v-3" stroke="#f7a800" stroke-width="2.2" stroke-linecap="round" transform="rotate(${a})"/>`,
            )
            .join("")
        : '<path d="M3-10A10 10 0 1 0 10 4 10 10 0 0 1 3-10" fill="#a9d3ee"/>'
    }</g>`;
  if (code > 0)
    art += `<path d="M8 22a5 5 0 0 1 0-10 8 8 0 0 1 15 0 5 5 0 1 1 1 10Z" fill="${code === 3 || wet || snow || storm ? "#8f9499" : "#b3b8bd"}"/>`;
  if (pour)
    art +=
      '<path d="m8 24-2 5m20-5-2 5m-3-1-1 3" stroke="#1d8fe8" stroke-width="2.4" stroke-linecap="round"/>';
  if (storm) art += '<path d="M16 17h5l-4 6h4l-9 9 3-7h-4Z" fill="#ffb300"/>';
  else if (snow)
    art +=
      '<path d="M9 24v6m-3-3h6m4-2v6m-3-3h6m4-4v6m-3-3h6" stroke="#4992d8" stroke-width="1.6"/>';
  else if (wet)
    art +=
      '<path d="m10 24-2 5m8-5-2 6m8-6-2 5" stroke="#1d8fe8" stroke-width="2.4" stroke-linecap="round"/>';
  else if (fog)
    art += '<path d="M5 25h22M8 29h16" stroke="#8f9499" stroke-width="2"/>';
  return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" role="img" aria-label="${label}"><title>${label}</title>${art}</svg>`;
}

// Brighter than the map ramp, for dark text on a white table.
const cell = [
  [0, 255, 255, 255],
  [2.4, 246, 250, 255],
  [3.4, 90, 205, 255],
  [4.4, 0, 200, 235],
  [5.4, 0, 226, 120],
  [6.4, 0, 233, 40],
  [7.7, 130, 230, 0],
  [9, 225, 215, 0],
  [10.8, 255, 150, 15],
  [13, 255, 105, 25],
  [15.5, 238, 45, 40],
  [20.6, 200, 20, 130],
  [31, 125, 20, 200],
];
export const windColor = (v) => css(cell, v || 0);

export function days(data) {
  const out = [];
  for (const p of data.hours) {
    const d = new Date(p.time + data.offset),
      id = d.toISOString().slice(0, 10);
    if (out.at(-1)?.id !== id) out.push({ id, date: d, hours: [] });
    out.at(-1).hours.push(p);
  }
  return out;
}
const dayName = (d, style) =>
  d.toLocaleDateString("en", { weekday: style, timeZone: "UTC" });
export const am =
  new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions()
    .hour12 ?? false;
export function hourText(h, html = false) {
  if (!am) return String(h).padStart(2, "0") + (html ? "" : ":00");
  const s = h < 12 ? "AM" : "PM";
  return (h % 12 || 12) + (html ? "<small>" + s + "</small>" : " " + s);
}

// Group hours into table columns. Rain adds up over the hours before each column.
export function columns(data, step) {
  const cols = [];
  let rain = 0,
    snow = 0,
    storm = 0;
  for (const p of data.hours) {
    // A storm in any hour of the column must show, not only in its last hour.
    if (p.code >= 95) storm = Math.max(storm, p.code);
    rain += p.rain || 0;
    snow += p.snow || 0;
    const local = new Date(p.time + data.offset);
    if (local.getUTCHours() % step) continue;
    cols.push({
      ...p,
      code: storm || p.code,
      rain,
      snow,
      hour: local.getUTCHours(),
      id: local.toISOString().slice(0, 10),
      date: local,
      light: sunUp(p.time, data.lat, data.lon),
    });
    rain = snow = storm = 0;
  }
  return cols;
}
function curve(points) {
  return points
    .map(([x, y], i) => {
      if (!i) return `M0 ${y}H${x}`;
      const [a, b] = points[i - 1],
        c = (a + x) / 2;
      return `C${c} ${b} ${c} ${y} ${x} ${y}`;
    })
    .join("");
}
export const COL = 30;
const fade = (cols, key, i) => {
  const v = cols[i][key],
    a = cols[i - 1]?.[key] ?? v,
    b = cols[i + 1]?.[key] ?? v;
  return `background:linear-gradient(90deg,${windColor((a + v) / 2)},${windColor(v)},${windColor((b + v) / 2)})`;
};
// "peers" are columns that share this table's scale, for comparing models.
// Rain as one smooth surface through the amount in each column. The slopes are
// monotone, so it never dips below zero or rises above the wettest column.
function water(cols, floor, height, id) {
  const y = cols.map((c) => (c.rain >= 0.05 ? height(c) : 0));
  if (!y.some(Boolean)) return "";
  const width = cols.length * COL,
    rise = y.map((v, i) => (y[i + 1] ?? v) - v),
    slope = y.map((_, i) => {
      const a = rise[i - 1] || 0,
        b = rise[i];
      return a * b > 0 ? (2 * a * b) / (a + b) : 0;
    });
  const up = (v) => (floor - v).toFixed(1);
  let path = `M0 ${floor}V${up(y[0])}H${COL / 2}`;
  for (let i = 1; i < y.length; i++) {
    const at = (i + 0.5) * COL;
    path += `C${at - (COL * 2) / 3} ${up(y[i - 1] + slope[i - 1] / 3)} ${at - COL / 3} ${up(y[i] - slope[i] / 3)} ${at} ${up(y[i])}`;
  }
  // Blend the color where rain turns into snow. Dry columns do not count.
  const stops = [];
  let last;
  cols.forEach((c, i) => {
    if (!y[i]) return;
    const kind = c.snow > 0.1 ? "snow" : "rain",
      stop = (n) =>
        `<stop class="${kind}" offset="${((n + 0.5) / cols.length).toFixed(5)}"/>`;
    if (last && last.kind !== kind) stops.push(last.stop(last.i), stop(i));
    else if (!last) stops.push(stop(i));
    last = { kind, i, stop };
  });
  return `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x2="${width}">${stops.join("")}</linearGradient></defs><path class="water" d="${path}H${width}V${floor}Z" fill="url(#${id})"/>`;
}

let uid = 0;
export function table(data, step, mode, peers) {
  const cols = columns(data, step),
    all = peers || cols,
    hill = "hill" + uid++;
  if (!cols.length) return { cols, html: "", rows: [] };
  const width = cols.length * COL;
  const ends = cols.map((c, i) => cols[i + 1]?.id !== c.id);
  const heads = [];
  cols.forEach((c) => {
    if (heads.at(-1)?.id === c.id) heads.at(-1).n++;
    else heads.push({ id: c.id, date: c.date, n: 1 });
  });
  const row = (cls, fn) =>
    `<tr class="${cls}">` +
    cols
      .map((c, i) => {
        const [body, style] = [fn(c, i)].flat();
        return `<td${ends[i] ? ' class="end"' : ""}${style ? ` style="${style}"` : ""}>${body}</td>`;
      })
      .join("") +
    "</tr>";
  const x = (i) => (i + 0.5) * COL;
  const head =
    `<tr class="r-day">` +
    heads
      .map(
        (h) =>
          `<td colspan="${h.n}" class="end"><span>${dayName(h.date, h.n * COL > 110 ? "long" : "short")} ${h.date.getUTCDate()}</span></td>`,
      )
      .join("") +
    "</tr>";
  const shades = `<div class="nights">${cols.map((c, i) => (c.light ? "" : `<i style="left:${i * COL}px"></i>`)).join("")}</div>`;
  const hoursRow = row("r-hour", (c) => hourText(c.hour, true));
  const icons = row("r-icon", (c) => weatherIcon(c, data.lat, data.lon));
  const temps = all.map((c) => c.t),
    lo = Math.min(...temps),
    span = Math.max(8, Math.max(...temps) - lo);
  const arrow = (c) =>
    `<svg viewBox="0 0 16 16" style="transform:rotate(${Math.round(c.dir + 180)}deg)"><path d="M8 1l5 6H10v8H6V7H3Z"/></svg>`;
  const arrows = row("r-dir", arrow);
  const wind = row("r-wind", (c, i) => [
    (mode === "compare" ? arrow(c) : "") + format("wind", c.wind),
    fade(cols, "wind", i),
  ]);
  const gusts = cols.some((c) => c.gust != null)
    ? row("r-gust", (c, i) => [format("wind", c.gust), fade(cols, "gust", i)])
    : "";
  const labels = [
    ["r-day", "", ""],
    ["r-hour", "Hours", ""],
  ];
  let graph, body;
  if (mode === "meteogram") {
    const height = 150,
      points = cols.map((c, i) => [x(i), 70 - (46 * (c.t - lo)) / span]);
    const press = all.map((c) => c.pressure).filter((v) => v != null),
      pLo = Math.min(...press),
      pSpan = Math.max(12, Math.max(...press) - pLo);
    const peak = Math.max(step, ...all.map((c) => c.rain));
    const rainHeight = (c) => Math.max(2, (52 * c.rain) / peak);
    let tags = "";
    points.forEach(([px, y], i) => {
      if (i % 2 === 0)
        tags += `<text x="${px}" y="${y - 6}">${format("temp", cols[i].t)}°</text>`;
    });
    const sky = cols
      .map((c, i) => {
        const cloud = `<rect x="${i * COL}" y="0" width="${COL}" height="${((c.cloud || 0) / 100) * 20}" fill="#9aa3ab" opacity="${0.25 + (c.cloud || 0) / 180}"/>`;
        return c.rain >= 0.05
          ? `${cloud}<text class="mm" x="${x(i)}" y="${height - rainHeight(c) - 3}">${format("rain", c.rain)}</text>`
          : cloud;
      })
      .join("");
    const pPath = press.length
      ? `<path d="${curve(cols.map((c, i) => [x(i), 132 - (40 * ((c.pressure ?? pLo) - pLo)) / pSpan]))}" fill="none" stroke="#3a9a52" stroke-width="1.4" stroke-dasharray="4 3"/>` +
        cols
          .map((c, i) =>
            i % 8 === 4 && c.pressure != null
              ? `<text class="hpa" x="${x(i)}" y="${127 - (40 * (c.pressure - pLo)) / pSpan}">${format("pressure", c.pressure)}</text>`
              : "",
          )
          .join("")
      : "";
    const line = curve(points);
    body =
      `<tr class="r-graph"><td colspan="${cols.length}"><svg width="${width}" height="${height}">${water(cols, height, rainHeight, hill)}${sky}<path d="${line}H${width}V${height}H0Z" fill="#ffb44720"/><path d="${line}H${width}" fill="none" stroke="#e8590c" stroke-width="2"/>${pPath}${tags}</svg></td></tr>` +
      wind +
      arrows;
    labels.push(
      ["r-icon", "", ""],
      ["r-graph", "Clouds<br><br>Temperature<br><br>Pressure<br><br>Rain", ""],
      ["r-wind", "Wind", "wind"],
      ["r-dir", "Wind dir.", ""],
    );
    graph = "";
  } else {
    const compare = mode === "compare";
    const line = curve(
      cols.map((c, i) => [x(i), 52 - (44 * (c.t - lo)) / span]),
    );
    // Rain rises from the bottom edge of the rain row, behind the numbers. The
    // scale is fixed, so a height means the same in every model. The square root
    // keeps light rain visible.
    const floor = compare ? 63 : 81,
      full = (10 * step) / 3;
    const rainHeight = (c) =>
      Math.max(3, 42 * Math.min(1, Math.sqrt(c.rain / full)));
    graph = `<svg class="hill" width="${width}" height="${floor}"><defs><linearGradient id="${hill}" x2="0" y2="1"><stop stop-color="#d7e85f" stop-opacity=".75"/><stop offset=".55" stop-color="#a5e58c" stop-opacity=".6"/><stop offset="1" stop-color="#c9f3c9" stop-opacity=".1"/></linearGradient></defs><path d="${line}H${width}V66H0Z" fill="url(#${hill})"/>${water(cols, floor, rainHeight, hill + "w")}</svg>`;
    body =
      row("r-temp", (c) => format("temp", c.t) + "°") +
      (compare
        ? ""
        : row("r-feels", (c) =>
            c.feels == null ? "" : format("temp", c.feels) + "°",
          )) +
      row("r-rain", (c) =>
        c.rain < 0.05
          ? ""
          : `<span class="${c.snow > 0.1 ? "snow" : ""}">${format("rain", c.rain)}</span>`,
      ) +
      wind +
      (compare ? "" : gusts + arrows);
    labels.push(
      ["r-icon", "", ""],
      ["r-temp", "Temperature", "temp"],
      ...(compare ? [] : [["r-feels", "Feels like", "temp"]]),
      ["r-rain", "Rain", "rain"],
      ["r-wind", "Wind", "wind"],
    );
    if (gusts && !compare) labels.push(["r-gust", "Wind gusts", "wind"]);
    if (!compare) labels.push(["r-dir", "Wind dir.", ""]);
  }
  return {
    cols,
    legend: labels
      .map(
        ([cls, name, group]) =>
          `<div class="${cls}"><span>${name}</span>${group ? `<button data-unit="${group}" title="Change unit">${unit(group)}</button>` : ""}</div>`,
      )
      .join(""),
    html: `<div class="sheet" style="width:${width}px">${shades}${graph}<table style="width:${width}px"><colgroup>${`<col style="width:${COL}px">`.repeat(cols.length)}</colgroup>${head}${hoursRow}${icons}${body}</table></div>`,
  };
}

export function widget(data) {
  const list = days(data)
    .filter((d, i) => i || d.hours.length > 8)
    .slice(0, 4);
  const all = list.flatMap((d) => d.hours),
    temps = all.map((p) => p.t),
    lo = Math.min(...temps),
    span = Math.max(8, Math.max(...temps) - lo),
    x = (i) => (100 * i) / (all.length - 1);
  const line = all
    .map((p, i) => `${i ? "L" : "M"}${x(i)} ${34 - (26 * (p.t - lo)) / span}`)
    .join("");
  const strip = all
    .filter((_, i) => i % 3 === 0)
    .map((p) => windColor(p.wind))
    .join(",");
  const drops = all
    .map((p, i) =>
      i % 3 === 1 && p.rain > 0.2 ? `<i style="left:${x(i)}%"></i>` : "",
    )
    .join("");

  const dayHtml = list
    .map((d) => {
      const t = d.hours.map((p) => p.t),
        wide = (100 * d.hours.length) / all.length,
        noon =
          d.hours.find(
            (p) => new Date(p.time + data.offset).getUTCHours() === 13,
          ) || d.hours[d.hours.length >> 1];

      return `<li style="width:${wide}%"><span>${dayName(d.date, "short").toUpperCase()}</span>${weatherIcon({ ...noon, code: summary(d.hours) ?? noon.code, total: d.hours.reduce((n, p) => n + (p.rain || 0), 0) }, data.lat, data.lon, 28)}<b>${format("temp", Math.min(...t))}° / <strong>${format("temp", Math.max(...t))}°</strong></b></li>`;
    })
    .join("");
  return `<ul><svg viewBox="0 0 100 36" preserveAspectRatio="none"><path d="${line}V36H0Z"/></svg>${dayHtml}</ul><div class="strip" style="background:linear-gradient(90deg,${strip})"></div><div class="drops">${drops}</div>`;
}
// Describe a day by its wettest daytime hour, or its typical sky.
function summary(hours) {
  const codes = hours.map((p) => p.code).filter((c) => c != null);
  const wet = hours.filter((p) => p.rain > 0.3 && p.code >= 51);
  if (wet.length > 1) return Math.max(...wet.map((p) => p.code));
  const sky = codes.filter((c) => c <= 3).sort((a, b) => a - b);
  return sky[sky.length >> 1];
}
export const windArrow = (dir) =>
  `<svg class="arrow" viewBox="0 0 16 16" style="transform:rotate(${Math.round(dir + 180)}deg)"><path d="M8 1l5 6H10v8H6V7H3Z" fill="currentColor"/></svg>`;
