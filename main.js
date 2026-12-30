import {
  bounds,
  draw,
  follow,
  map,
  placeName,
  redrawWeather,
  resize,
  sampleAt,
  searchCities,
  setFrame,
  setParticles,
  settleView,
} from "./render.js";
import {
  LAYERS,
  P,
  T,
  U,
  V,
  css,
  format,
  setUnit,
  store,
  unit,
  unitOptions,
} from "./layers.js";
import { SAMPLED, loadSamples, sampledField, sampledHours } from "./samples.js";
import {
  COL,
  compareForecasts,
  hourText,
  pointForecast,
  table,
  widget,
  windArrow,
} from "./forecast.js";
import { board, hideModel, pinModel, showUpdates } from "./compare.js";
import { bindRail, dragScroll, lockWheel } from "./scroll.js";
import { closeRadar, openRadar, radarAt } from "./radar.js";
import { cooldown } from "./weather.js";
import {
  createIcons,
  ChartSpline,
  ChevronDown,
  Cloud,
  CloudRain,
  CloudSun,
  Droplets,
  Eye,
  EyeOff,
  Gauge,
  House,
  Info,
  LocateFixed,
  Maximize,
  Menu,
  Minus,
  Pause,
  Pin,
  Play,
  Plus,
  Radar,
  Rows3,
  Search,
  Thermometer,
  Tornado,
  Waves,
  Wind,
  X,
  Zap,
} from "lucide";

const $ = (s) => document.querySelector(s);
const icons = () =>
  createIcons({
    icons: {
      ChartSpline,
      ChevronDown,
      Cloud,
      CloudRain,
      CloudSun,
      Droplets,
      Eye,
      EyeOff,
      Gauge,
      House,
      Info,
      LocateFixed,
      Maximize,
      Menu,
      Minus,
      Pause,
      Pin,
      Play,
      Plus,
      Radar,
      Rows3,
      Search,
      Thermometer,
      Tornado,
      Waves,
      Wind,
      X,
      Zap,
    },
  });
const icon = (name) => `<i data-lucide="${name}"></i>`;
const small = () => innerWidth < 730;
const H = 3600000,
  start = Math.floor(Date.now() / H) * H,
  date = (i) => new Date(start + i * H);
// "hours" is a first guess at the range, until the newest run is known.
const MODELS = {
  ecmwf: {
    name: "ECMWF",
    note: "9km",
    hours: 348,
    sources: ["ecmwf_ifs", "ecmwf_ifs025", "ecmwf_wam025"],
  },
  gfs: {
    name: "GFS",
    note: "13km",
    hours: 376,
    sources: ["ncep_gfs013", "ncep_gfs025"],
  },
  wn3: { name: "WeatherNext 3", note: "AI", hours: 340 },
};
// Which file set holds a variable. Null means the model does not offer it.
function sourceOf(model, name) {
  if (name.startsWith("wave_")) return "ecmwf_wam025";
  if (model === "wn3") return SAMPLED.includes(name) ? "samples" : null;
  if (model === "gfs")
    return [P, "wind_gusts_10m", "cape", "visibility"].includes(name)
      ? "ncep_gfs025"
      : "ncep_gfs013";
  if (["relative_humidity_2m", "cape"].includes(name)) return "ecmwf_ifs025";
  if (["wind_gusts_10m", "visibility"].includes(name)) return "ecmwf_ifs";
  return map.getZoom() >= 4.75 ? "ecmwf_ifs" : "ecmwf_ifs025";
}
const hash = decodeURIComponent(location.hash.slice(1)).split(",");
const state = {
  layer: LAYERS[hash[0]] ? hash[0] : store.get("layer", "wind"),
  model: store.get("model", "ecmwf"),
  isobars: store.get("isobars", false),
  particles:
    store.get("particles", true) &&
    !matchMedia("(prefers-reduced-motion: reduce)").matches,
  index: 0,
};
if (!LAYERS[state.layer]) state.layer = "wind";
if (!MODELS[state.model]) state.model = "ecmwf";
const offers = (model) =>
  LAYERS[state.layer].vars.every((v) => sourceOf(model, v)) &&
  (state.layer !== "waves" || model === "ecmwf");
const live = () => !!LAYERS[state.layer].live;
const active = () => (offers(state.model) ? state.model : "ecmwf");

// ---- Forecast range ----
let last = 0,
  days = [];
// Each model ends at its own time, so the timeline follows the active model.
function setRange(hours) {
  MODELS[active()].hours = hours;
  if (hours === last) return;
  last = hours;
  days = [];
  for (let i = 0; i <= last; i++) {
    if (!i || date(i).getDate() !== date(i - 1).getDate()) days.push([]);
    days.at(-1).push(i);
  }
  state.index = Math.min(state.index, last);
  range.max = last;
  showTimeline();
}

// ---- Loading map fields ----
let revision = 0,
  frame = {},
  pendingDraw,
  retry,
  detail = null,
  picked = null;
function paint() {
  setFrame(frame);
  pendingDraw ??= requestAnimationFrame(() => {
    pendingDraw = null;
    redrawWeather();
    showPicker();
  });
}
function status(message) {
  $("#status").hidden = !message;
  $("#status").textContent = message || "";
}
function report(err) {
  const wait = active() === "wn3" ? cooldown() : 0;
  if (!wait) return status(err.message + " · Retry");
  status(
    "Weather request limit reached. Retrying at " +
      new Date(Date.now() + wait).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }),
  );
  clearTimeout(retry);
  retry = setTimeout(
    () => !document.hidden && refresh(),
    Math.min(wait + 300, 2147483647),
  );
}
async function refresh() {
  const token = ++revision,
    current = () => token === revision,
    { layer } = state,
    model = active(),
    def = LAYERS[layer],
    area = bounds();
  if (def.live) {
    clearTimeout(widening);
    if (frame.layer !== layer) {
      frame = { layer };
      paint();
      $("#loading").hidden = false;
    }
    try {
      await openRadar(showPicker);
      if (current()) status("");
    } catch (err) {
      if (current()) status(err.message + " · Retry");
    } finally {
      if (current()) $("#loading").hidden = true;
    }
    return;
  }
  setRange(MODELS[model].hours);
  status("");
  $("#loading").hidden = false;
  if (LAYERS[frame.layer]?.live) frame = {};
  if (frame.layer !== layer) frame = { ...frame, extra: null };
  if (!state.isobars) frame.pressure = null;
  clearTimeout(widening);
  const key = [model, layer, state.index].join();
  const apply = (part) => {
    if (!current()) return;
    frame = { ...frame, ...part };
    paint();
  };
  try {
    if (model === "wn3") {
      await loadSamples(start, current);
      if (!current()) return;
      setRange(sampledHours() - 1);
      const get = (name) => sampledField(name, state.index);
      apply({
        layer,
        main: def.vars.map(get),
        factor: layer === "rain" ? 3 : 1,
        extra: layer === "clouds" ? get("precipitation") : null,
        wide: null,
        extraFactor: 3,
        wind: [get(U), get(V)],
        temp: get(T),
        pressure: state.isobars ? get(P) : null,
      });
      return;
    }
    const fields = await import("./fields.js");
    const end = await fields.lastTime(MODELS[model].sources);
    if (!current()) return;
    setRange(Math.floor((end - start) / H));
    const time = start + state.index * H;
    const load = (name, light, region = area) => {
      let source = sourceOf(model, name);
      // Labels, particles and isobars do not need the 9 km grid.
      if (light && source === "ecmwf_ifs") source = "ecmwf_ifs025";
      return fields.load(source, name, time, region);
    };
    const main = Promise.all(def.vars.map((v) => load(v)));
    const jobs = [
      main.then((r) =>
        apply({
          layer,
          main: r.map((x) => x.field),
          factor: layer === "rain" ? 3 / r[0].step.hours : 1,
          wide: frame.wide?.key === key ? frame.wide : null,
          ...(layer === "wind" && { wind: r.map((x) => x.field) }),
          ...(layer === "temp" && { temp: r[0].field }),
        }),
      ),
    ];
    const side = (job) => jobs.push(job.catch((err) => console.warn(err)));
    if (layer === "waves")
      side(
        load("wave_direction").then(({ field }) =>
          apply({ wind: fields.direction(field).map((f) => scaled(f, 9)) }),
        ),
      );
    else if (layer !== "wind")
      side(
        Promise.all([load(U, true), load(V, true)]).then((r) =>
          apply({ wind: r.map((x) => x.field) }),
        ),
      );
    if (layer !== "temp")
      side(load(T, true).then((r) => apply({ temp: r.field })));
    if (state.isobars)
      side(load(P, true).then((r) => apply({ pressure: r.field })));
    if (def.extra)
      side(
        Promise.all([load(def.extra), main]).then(([r]) =>
          apply({ extra: r.field, extraFactor: 3 / r.step.hours }),
        ),
      );
    await Promise.all(jobs);
    if (current() && !navigator.connection?.saveData)
      widening = setTimeout(() => widen(key, area, load, current), 400);
  } catch (err) {
    if (current()) report(err);
  } finally {
    if (current()) $("#loading").hidden = true;
  }
}
// Load a coarse copy of the surroundings while idle, so that zooming out shows
// weather at once.
let widening;
async function widen(key, area, load, current) {
  const { vars } = LAYERS[state.layer],
    source = sourceOf(active(), vars[0]);
  // Gusts and visibility exist only on the 9 km grid, which is too large.
  const coarse = !["wind_gusts_10m", "visibility"].includes(vars[0]);
  if (source === "ecmwf_ifs" && !coarse) return;
  const extend = source === "ncep_gfs013" ? 0.5 : 1,
    tall = (area.north - area.south) * extend,
    broad = (area.east - area.west) * extend;
  const around = {
    north: Math.min(area.north + tall, 90),
    south: Math.max(area.south - tall, -90),
    west: area.west - broad,
    east: area.east + broad,
  };
  try {
    const r = await Promise.all(vars.map((v) => load(v, true, around)));
    if (!current()) return;
    const factor = state.layer === "rain" ? 3 / r[0].step.hours : 1;
    frame = { ...frame, wide: { key, factor, fields: r.map((x) => x.field) } };
    // Nothing changes in the current view, so there is no need to redraw.
    setFrame(frame);
  } catch (err) {
    console.warn(err);
  }
}
const scaled = (field, k) => ({
  data: field.data,
  row(lat, lons, out, at) {
    field.row(lat, lons, out, at);
    for (let i = 0; i < lons.length; i++) out[at + i] *= k;
  },
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !$("#status").hidden && !cooldown()) refresh();
});

// ---- Layers, models and legend ----
const swatch = (ramp) => {
  const at = (f) => css(ramp, ramp[Math.round(f * (ramp.length - 1))][0]);
  return `radial-gradient(circle at 68% 30%,${at(0.95)},${at(0.72)} 28%,${at(0.5)} 52%,${at(0.25)} 85%)`;
};
function layerButtons(list) {
  return list
    .map(
      ([id, l]) =>
        `<button data-layer="${id}" aria-pressed="${id === state.layer}"><span>${l.name}</span><b style="background:${swatch(l.ramp)}">${icon(l.icon)}</b></button>`,
    )
    .join("");
}
function showLayers() {
  const all = Object.entries(LAYERS);
  $("#overlays").innerHTML =
    layerButtons(all.filter(([id, l]) => !l.more || id === state.layer)) +
    '<button id="more"><span>More layers...</span></button>';
  const model = active();
  $("#models").innerHTML = Object.entries(MODELS)
    .map(
      ([id, m]) =>
        `<button data-model="${id}" aria-pressed="${id === model}" ${offers(id) ? "" : 'disabled title="This layer is not available in ' + m.name + '"'}>${id === "ecmwf" && state.layer === "waves" ? "ECMWF WAM<small>25km</small>" : m.name + "<small>" + m.note + "</small>"}</button>`,
    )
    .join("");
  if (live())
    $("#models").innerHTML =
      '<span>Radar, every 10 min</span><span>Snow<i class="snow-key"></i></span>';
  $("#isobars").ariaChecked = state.isobars;
  $("#animation").ariaChecked = state.particles;
  const { ticks, ramp, unit: group } = LAYERS[state.layer],
    n = ticks.length + 1,
    stops = [css(ramp, ticks[0]) + " 0%"];
  ticks.forEach((v, i) => {
    stops.push(css(ramp, v) + " " + (100 * (i + 1.5)) / n + "%");
    if (i < ticks.length - 1)
      for (const f of [0.25, 0.5, 0.75])
        stops.push(
          css(ramp, v + (ticks[i + 1] - v) * f) +
            " " +
            (100 * (i + 1.5 + f)) / n +
            "%",
        );
  });
  $("#legend").style.background =
    "linear-gradient(90deg," + stops.join(",") + ")";
  $("#legend").innerHTML =
    `<span>${unit(group)}</span>` +
    ticks.map((v) => `<span>${format(group, v)}</span>`).join("");
  icons();
}
function showMode() {
  document.body.classList.toggle("radar", live());
  if (live()) return stop();
  closeRadar();
  // A hidden timeline loses its scroll position.
  showTime();
}
function setLayer(id) {
  state.layer = id;
  showMode();
  store.set("layer", id);
  showLayers();
  drawer(null);
  address();
  refresh();
}
function setModel(id) {
  state.model = id;
  store.set("model", id);
  showLayers();
  refresh();
  loadHome();
  if (detail) openDetail(detail.lat, detail.lon, detail.title);
}
function cycleUnit(group) {
  const all = unitOptions(group);
  setUnit(group, all[(all.indexOf(unit(group)) + 1) % all.length]);
  unitsChanged();
}
function unitsChanged() {
  showLayers();
  paint();
  showPicker();
  showHome();
  if (detail?.data) showDetail(true);
  if ($("#compare").open) showCompare(true);
}
$("#overlays").onclick = (e) => {
  const b = e.target.closest("button");
  if (b?.id === "more") drawer("menu");
  else if (b) setLayer(b.dataset.layer);
};
$("#models").onclick = (e) => {
  const b = e.target.closest("[data-model]");
  if (b) setModel(b.dataset.model);
};
$("#legend").onclick = () => cycleUnit(LAYERS[state.layer].unit);
$("#isobars").onclick = () => {
  state.isobars = !state.isobars;
  store.set("isobars", state.isobars);
  showLayers();
  if (!state.isobars) {
    frame = { ...frame, pressure: null };
    paint();
  }
  refresh();
};
$("#animation").onclick = () => {
  state.particles = !state.particles;
  store.set("particles", state.particles);
  setParticles(state.particles);
  showLayers();
};

// ---- Menu drawer ----
const unitNames = {
  temp: "Temperature",
  wind: "Wind",
  rain: "Rain",
  pressure: "Pressure",
  height: "Waves",
  distance: "Visibility",
};
function drawer(mode) {
  const panel = $("#drawer");
  panel.hidden = !mode;
  $("#menu").ariaExpanded = !!mode;
  document.body.classList.toggle("menu-open", !!mode);
  if (!mode) return;
  panel.innerHTML =
    `<header><strong>${mode === "info" ? "Data sources" : "Menu"}</strong><button data-close aria-label="Close menu">${icon("x")}</button></header>` +
    (mode === "info"
      ? ""
      : `<h2>Layers</h2><div class="grid">${layerButtons(Object.entries(LAYERS))}</div>
    <h2>Forecast model</h2><div class="choice">${Object.entries(MODELS)
      .map(
        ([id, m]) =>
          `<button data-model="${id}" aria-pressed="${id === active()}" ${offers(id) ? "" : "disabled"}>${m.name}</button>`,
      )
      .join("")}</div>
    <h2>Display</h2><div class="choice"><button data-toggle="isobars" ${live() ? "disabled" : ""} aria-pressed="${state.isobars}">Pressure isolines</button><button data-toggle="animation" ${live() ? "disabled" : ""} aria-pressed="${state.particles}">Particles animation</button></div>
    <h2>Units</h2>${Object.entries(unitNames)
      .map(
        ([g, name]) =>
          `<div class="units"><span>${name}</span><div class="choice">${unitOptions(
            g,
          )
            .map(
              (u) =>
                `<button data-group="${g}" data-value="${u}" aria-pressed="${u === unit(g)}">${u}</button>`,
            )
            .join("")}</div></div>`,
      )
      .join("")}`) +
    `<h2>About</h2><p>Forecasts from ECMWF IFS and WAM, NOAA GFS and Google WeatherNext 3 through <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> (CC BY 4.0). WeatherNext 3 map colors are interpolated from about 60 sampled points per view. Forecasts are informational.</p>
    <p>Compare forecasts also uses models from DWD, Environment Canada, UK Met Office, Météo-France, JMA and NOAA (<a href="https://open-meteo.com/en/licence" target="_blank" rel="noreferrer">licences</a>).</p>
    <p>Live radar from <a href="https://www.rainviewer.com/" target="_blank" rel="noreferrer">RainViewer</a>, a composite of public weather radars. Dark areas have no radar coverage.</p>
    <p>Map from <a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">© OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>. Relief <a href="https://mapterhorn.com/attribution" target="_blank" rel="noreferrer">© Mapterhorn</a>. Country names from Natural Earth. Cities adapted from <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">GeoNames</a> (CC BY 4.0). Map times use your device time zone.</p>`;
  icons();
}
$("#menu").onclick = () => drawer($("#drawer").hidden ? "menu" : null);
$("#info").onclick = () => drawer("info");
$("#drawer").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const { layer, model, group, value, toggle } = b.dataset;
  if (layer) return setLayer(layer);
  if (model) setModel(model);
  else if (toggle) $("#" + toggle).click();
  else if (group) {
    setUnit(group, value);
    unitsChanged();
  } else return drawer(null);
  const top = $("#drawer").scrollTop;
  drawer("menu");
  $("#drawer").scrollTop = top;
};

// ---- Timeline ----
const range = $("#track input"),
  scroller = $("#scroller");
const DAY = 150;
function showTimeline() {
  const mobile = small();
  $("#track").style.width = mobile ? ((last + 1) / 24) * DAY + "px" : "";
  $("#days").innerHTML = days
    .map((g, i) => {
      const d = date(g[0]),
        weekday = mobile && g.length > 12 ? "long" : "short";
      return `<button data-day="${i}" style="flex:${g.length} 1 0">${g.length > 6 || (mobile && g.length > 2) ? `<span>${d.toLocaleDateString("en", { weekday })}</span> ${d.getDate()}` : ""}</button>`;
    })
    .join("");
  showTime();
}
let selfScroll = 0;
function showTime(scroll = true) {
  const share = (100 * state.index) / (last + 1);
  $("#progress i").style.width = share + "%";
  const text = hourText(date(state.index).getHours());
  $("#track output").textContent = text;
  $("#track output").style.left = small() ? "" : share + "%";
  range.value = state.index;
  range.ariaValueText =
    date(state.index).toLocaleDateString("en", { weekday: "long" }) +
    " " +
    text;
  if (small() && scroll) {
    selfScroll = Date.now();
    scroller.scrollLeft = (state.index / 24) * DAY;
  }
  cursor();
}
let timer;
function seek(i, { delay = 0, scroll = true } = {}) {
  i = Math.max(0, Math.min(last, Math.round(i)));
  if (i === state.index && !delay) return showTime(scroll);
  state.index = i;
  showTime(scroll);
  clearTimeout(timer);
  timer = setTimeout(refresh, delay);
}
range.oninput = () => {
  stop();
  seek(+range.value, { delay: 160 });
};
// The native range snaps to its thumb. Read the pointer directly instead.
$("#track").onpointerdown = (e) => {
  if (small()) return;
  const box = $("#track").getBoundingClientRect();
  const at = (ev) => ((ev.clientX - box.left) / box.width) * (last + 1);
  stop();
  e.preventDefault();
  seek(at(e), { delay: 1 });
  const move = (ev) => seek(at(ev), { delay: 160 });
  addEventListener("pointermove", move);
  addEventListener(
    "pointerup",
    () => removeEventListener("pointermove", move),
    { once: true },
  );
};
scroller.onscroll = () => {
  if (!small() || Date.now() - selfScroll < 120) return;
  stop();
  const i = Math.round((scroller.scrollLeft / DAY) * 24);
  if (i !== state.index) seek(i, { delay: 180, scroll: false });
};
$("#days").onclick = (e) => {
  const b = e.target.closest("[data-day]");
  if (!b || (!small() && e.detail)) return;
  stop();
  const g = days[b.dataset.day];
  seek(g.find((i) => date(i).getHours() === 12) ?? g[0]);
};
let playing = 0;
function stop() {
  if (!playing) return;
  playing = 0;
  playButton();
}
function playButton() {
  $("#play").innerHTML = icon(playing ? "pause" : "play");
  $("#play").ariaLabel = playing ? "Pause forecast" : "Play forecast";
  icons();
}
$("#play").onclick = async () => {
  if (playing) return stop();
  const run = (playing = Date.now());
  playButton();
  while (playing === run) {
    const tick = Date.now();
    // Wait for each frame, so slow connections never skip weather.
    state.index = state.index + 3 > last ? 0 : state.index + 3;
    showTime();
    await refresh();
    await new Promise((r) =>
      setTimeout(r, Math.max(60, 550 - Date.now() + tick)),
    );
  }
};

// ---- Picker ----
function movePicker() {
  const spot = detail || picked;
  if (!spot) return;
  const p = map.latLngToContainerPoint(nearestTurn(spot));
  (detail ? $("#pin") : $("#picker")).style.transform =
    `translate(${p.x}px,${p.y}px)`;
}
function showPicker() {
  const box = $("#picker");
  box.hidden = !picked || !!detail;
  $("#pin").hidden = !detail;
  const spot = detail || picked;
  if (!spot) return;
  movePicker();
  if (detail) return;
  const def = LAYERS[state.layer];
  box.querySelector(".title").textContent = def.name;
  if (def.live) return showRadarValue(spot);
  let html = "…";
  if (frame.main && frame.layer === state.layer) {
    const [a, b] = frame.main.map((f) => sampleAt(f, spot.lat, spot.lon));
    const v = def.value(a * (frame.factor || 1), b);
    const u = unit(def.unit) + (def.unit === "rain" ? " / 3h" : "");
    html =
      v === v
        ? (state.layer === "wind"
            ? windArrow((Math.atan2(-a, -b) * 180) / Math.PI)
            : "") + `<b>${format(def.unit, v)}</b> <u>${u}</u>`
        : "No data";
  }
  $("#value").innerHTML = html;
}
let asking = 0;
async function showRadarValue(spot) {
  const turn = ++asking;
  let html;
  try {
    const hit = await radarAt(spot.lat, spot.lon);
    html = hit
      ? `<b>${format("dbz", hit.v)}</b> <u>${unit("dbz")}</u>${hit.snow ? " snow" : ""}`
      : hit === null
        ? "Dry"
        : "No coverage";
  } catch {
    html = "No data";
  }
  if (turn === asking && live()) $("#value").innerHTML = html;
}
// Show the copy of a longitude closest to the current view.
function nearestTurn({ lat, lon }) {
  const c = map.getCenter().lng;
  return [lat, lon + 360 * Math.round((c - lon) / 360)];
}
function pick(lat, lon) {
  picked = { lat, lon };
  document.body.classList.add("picking");
  showPicker();
}
function unpick() {
  picked = null;
  document.body.classList.remove("picking");
  showPicker();
}
$("#unpick").onclick = unpick;
$("#value").onclick = (e) => {
  if (e.target.tagName === "U") cycleUnit(LAYERS[state.layer].unit);
};
$("#open").onclick = () => openDetail(picked.lat, picked.lon);
$("#picker").onpointerdown = (e) => {
  if (e.target.closest("button,u")) return;
  e.preventDefault();
  const from = map.latLngToContainerPoint(nearestTurn(picked));
  const move = (ev) => {
    const p = map
      .containerPointToLatLng([
        from.x + ev.clientX - e.clientX,
        from.y + ev.clientY - e.clientY,
      ])
      .wrap();
    pick(p.lat, p.lng);
  };
  addEventListener("pointermove", move);
  addEventListener(
    "pointerup",
    () => removeEventListener("pointermove", move),
    { once: true },
  );
};

// ---- Location forecast ----
let step = store.get("step", 3),
  tab = "basic",
  sheet = null;
async function openDetail(lat, lon, title) {
  const place = title || placeName(lat, lon).name;
  const spot = (detail = { lat, lon, title: place });
  picked = null;
  document.body.classList.add("detail-open");
  document.body.classList.remove("picking");
  $("#detail").hidden = false;
  input.value = place;
  showDetail();
  reveal();
  showPicker();
  address();
  try {
    const data = await pointForecast(state.model, lat, lon, start);
    if (detail !== spot) return;
    spot.data = data;
  } catch (err) {
    if (detail !== spot) return;
    spot.error = err.message;
  }
  showDetail();
}
// Keep the point visible above the panel.
function reveal() {
  const room = innerHeight - $("#detail").offsetHeight,
    p = map.latLngToContainerPoint(nearestTurn(detail));
  if (p.y > room - 40 || p.y < 60 || p.x < 20 || p.x > innerWidth - 20)
    map.panBy([p.x - innerWidth / 2, p.y - room / 2], { animate: false });
}
function showDetail(keep) {
  const { data, error } = detail,
    pane = $("#scroll"),
    left = keep ? pane.scrollLeft : 0;
  $("#tabs").innerHTML =
    `<button data-step role="switch" aria-checked="${step === 1}">1h forecast</button>
    <button data-tab="basic" aria-pressed="${tab === "basic"}">${icon("cloud-sun")}Basic</button>
    <button data-tab="meteogram" aria-pressed="${tab === "meteogram"}">${icon("chart-spline")}Meteogram</button>
    <button data-compare>${icon("rows-3")}Compare<span> forecasts</span></button>
    <label>Source: <select aria-label="Forecast source">${Object.entries(MODELS)
      .map(
        ([id, m]) =>
          `<option value="${id}" ${id === state.model ? "selected" : ""}>${m.name}</option>`,
      )
      .join("")}</select></label>`;
  $("#detail .note").textContent =
    error ||
    (!data
      ? "Loading forecast…"
      : data.estimated
        ? "Estimated from nearby samples"
        : data.device
          ? "Times in your time zone"
          : "Times local to " + detail.title);
  sheet = data ? table(data, step, tab) : null;
  $("#rows").innerHTML = sheet?.legend || "";
  pane.innerHTML = sheet?.html || "";
  pane.firstElementChild?.insertAdjacentHTML(
    "beforeend",
    '<i id="cursor" class="cursor"></i>',
  );
  pane.scrollLeft = left;
  icons();
  cursor(!keep);
}
function cursor(scroll) {
  const line = $("#cursor");
  if (!line || !sheet?.cols.length) return;
  const x =
    ((start + state.index * H - sheet.cols[0].time) / (step * H) + 0.5) * COL;
  line.style.left = Math.max(0, x) + "px";
  $("#moment").textContent = hourText(
    new Date(start + state.index * H + detail.data.offset).getUTCHours(),
  );
  const pane = $("#scroll");
  if (scroll || x < pane.scrollLeft || x > pane.scrollLeft + pane.clientWidth)
    pane.scrollLeft = Math.max(0, x - 60);
  moment();
}
// The time bubble sits above the table and follows its scroll position.
function moment() {
  const pane = $("#scroll"),
    x = parseFloat($("#cursor")?.style.left) - pane.scrollLeft;
  $("#moment").hidden = !(x >= 0 && x <= pane.clientWidth);
  $("#moment").style.left = pane.offsetLeft + x + "px";
}
$("#scroll").onscroll = moment;
function closeDetail() {
  if (!detail) return;
  detail = null;
  sheet = null;
  $("#detail").hidden = true;
  document.body.classList.remove("detail-open");
  input.value = home.name;
  showPicker();
  address();
}
$("#close").onclick = closeDetail;
$("#tabs").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if ("compare" in b.dataset) return openCompare();
  if (b.dataset.tab) tab = b.dataset.tab;
  else {
    step = step === 1 ? 3 : 1;
    store.set("step", step);
  }
  showDetail();
  reveal();
};
$("#tabs").onchange = (e) => setModel(e.target.value);
$("#rows").onclick = (e) => {
  if (e.target.dataset.unit) cycleUnit(e.target.dataset.unit);
};
$("#scroll").onclick = (e) => {
  if (!sheet || dragged) return;
  const x = e.clientX - $("#scroll .sheet").getBoundingClientRect().left,
    c = sheet.cols[Math.floor(x / COL)];
  if (!c) return;
  stop();
  seek((c.time - start) / H);
};
let dragged = false;
$("#scroll").onpointerdown = (e) => {
  dragged = false;
  dragScroll(e, $("#scroll"), null, () => (dragged = true));
};

// ---- Model comparison ----
let compared = null,
  compareView = "compare";
async function openCompare() {
  const spot = (compared = {
    lat: detail.lat,
    lon: detail.lon,
    title: detail.title,
  });
  if (!$("#compare").open) $("#compare").showModal();
  showCompare();
  try {
    const models = await compareForecasts(spot.lat, spot.lon, start);
    if (compared !== spot) return;
    spot.models = models;
  } catch (err) {
    if (compared !== spot) return;
    spot.error = err.message;
  }
  if ($("#compare").open) showCompare();
}
function showCompare(keep) {
  const pane = $("#board"),
    scrollLeft = $("#board .stack")?.scrollLeft || 0,
    { scrollTop } = pane,
    { models, error } = compared;
  const view = (id, name, glyph) =>
    `<button data-view="${id}" aria-pressed="${compareView === id}">${icon(glyph)}${name}</button>`;
  const result =
    models && board(models, step, compareView, start + state.index * H);
  pane.innerHTML =
    `<header><h1></h1><p>Compare forecasts</p><div class="switches"><div class="pill">${view("compare", "Basic", "cloud-sun")}${view("meteogram", "Meteogram", "chart-spline")}</div><button data-step role="switch" aria-checked="${step === 1}">1h forecast</button></div></header>` +
    (result
      ? result.html
      : error
        ? '<p class="message" role="alert"><span></span> <button data-retry>Retry</button></p>'
        : '<p class="message" role="status">Loading forecasts…</p>');
  $("#board h1").textContent = compared.title;
  if (error) $("#board .message span").textContent = error;
  icons();
  if (models) showUpdates(pane, models);
  pane.scrollTop = keep ? scrollTop : 0;
  const strip = $("#board .stack");
  if (!strip) return;
  strip.scrollLeft = keep ? scrollLeft : result.cursor - 60;
  bindRail(strip, $("#board .rail"));
}
$("#board").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const { hide, pin, view, unit: group } = b.dataset;
  if (group) return cycleUnit(group);
  if ("retry" in b.dataset) return openCompare();
  if (view) compareView = view;
  else if (hide) hideModel(hide);
  else if (pin) pinModel(pin);
  else {
    step = step === 1 ? 3 : 1;
    store.set("step", step);
    showDetail();
  }
  showCompare(!("step" in b.dataset));
};
$("#board").onpointerdown = (e) =>
  dragScroll(e, $("#board .stack"), $("#board"));
lockWheel($("#board"), () => $("#board .stack"));
$("#board").onkeydown = (e) => {
  const way = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!way) return;
  e.preventDefault();
  $("#board .stack")?.scrollBy({ left: way * 4 * COL });
};
setInterval(() => {
  if ($("#compare").open && compared?.models)
    showUpdates($("#board"), compared.models);
}, 60000);
$("#close-compare").onclick = () => $("#compare").close();

// ---- Search and home location ----
const input = $(".search input"),
  results = $("#results");
let home, homeData;
async function loadHome() {
  const spot = home;
  try {
    const data = await pointForecast(state.model, spot.lat, spot.lon, start);
    if (home === spot) homeData = data;
  } catch {
    if (home === spot) homeData = null;
  }
  showHome();
}
function showHome() {
  const el = $("#widget");
  el.hidden = !homeData;
  if (!homeData) return;
  const now =
    homeData.hours.find((p) => p.time >= start) || homeData.hours.at(-1);
  el.innerHTML = `<div class="now"><strong>${format("temp", now.t)}<sup>°</sup></strong><small>${windArrow(now.dir)}${format("wind", now.wind)} ${unit("wind")}</small></div><div class="week">${widget(homeData)}</div>`;
}
function setHome(spot) {
  home = spot;
  homeData = null;
  store.set("home", spot);
  input.value = detail ? detail.title : spot.name;
  loadHome();
}
$("#widget").onclick = () => {
  map.setView([home.lat, home.lon], map.getZoom(), { animate: false });
  openDetail(home.lat, home.lon, home.name);
};
$("#go-home").onclick = () =>
  map.setView([home.lat, home.lon], map.getZoom(), { animate: false });
$("#locate").onclick = () =>
  navigator.geolocation.getCurrentPosition(
    ({ coords: { latitude: lat, longitude: lon } }) => {
      setHome({ lat, lon, name: placeName(lat, lon).name });
      map.setView([lat, lon], Math.max(map.getZoom(), 7), { animate: false });
    },
    () => status("Location unavailable · Dismiss"),
  );
input.onfocus = () => input.select();
input.oninput = () => {
  const found = searchCities(input.value);
  results.replaceChildren();
  results.hidden = !input.value.trim();
  for (const c of found) {
    const b = document.createElement("button"),
      country = document.createElement("small");
    country.textContent = c.country;
    b.append(c.name, country);
    b.onclick = () => {
      results.hidden = true;
      input.blur();
      map.setView([c.lat, c.lon], Math.max(6, map.getZoom()), {
        animate: false,
      });
      openDetail(c.lat, c.lon, c.name);
    };
    results.append(b);
  }
  if (!found.length) results.textContent = "No cities found";
};
input.onblur = () =>
  setTimeout(() => {
    if (document.activeElement !== input)
      input.value = detail ? detail.title : home.name;
  }, 200);

// ---- Map events ----
let settle;
function address() {
  const c = map.getCenter().wrap(),
    digits = map.getZoom() > 11 ? 5 : 3;
  history.replaceState(
    null,
    "",
    "#" +
      [
        state.layer,
        c.lat.toFixed(digits),
        c.lng.toFixed(digits),
        +map.getZoom().toFixed(2),
      ].join(","),
  );
}
const valid =
  hash.length > 3 && hash.slice(1, 4).every((v) => isFinite(v) && v);
map.setView(
  valid ? [+hash[1], +hash[2]] : [48.8566, 2.3522],
  valid ? +hash[3] : 5,
);
map.on("click", (e) => {
  if (!$("#drawer").hidden) return drawer(null);
  const p = e.latlng.wrap();
  if (detail) openDetail(p.lat, p.lng);
  else pick(p.lat, p.lng);
});
let asked = 0;
map.on("movestart", () => clearTimeout(settle));
map.on("move", () => {
  follow();
  movePicker();
  // Fetch new areas during a long move. WeatherNext requests are rate limited.
  if (
    performance.now() - asked > 500 &&
    $("#loading").hidden &&
    active() !== "wn3"
  ) {
    asked = performance.now();
    refresh();
  }
});
map.on("moveend", () => {
  settleView();
  clearTimeout(settle);
  settle = setTimeout(
    () => {
      address();
      refresh();
    },
    active() === "wn3" ? 750 : 180,
  );
});
map.on("resize", () => {
  resize();
  draw();
  showTimeline();
  showPicker();
  clearTimeout(settle);
  settle = setTimeout(refresh, 250);
});
$("#plus").onclick = () => map.zoomIn(1);
$("#minus").onclick = () => map.zoomOut(1);
$("#full").onclick = () =>
  document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen?.();
$("#status").onclick = () => refresh();
document.onkeydown = (e) => {
  // The dialog handles its own Escape key.
  if ($("#compare").open) return;
  const typing = document.activeElement === input;
  if (e.key === "/" && !typing) {
    e.preventDefault();
    input.focus();
  }
  if (e.key === "Enter" && typing) results.querySelector("button")?.click();
  if (e.key === "Escape") {
    if (!results.hidden) results.hidden = true;
    else if (!$("#drawer").hidden) drawer(null);
    else if (detail) closeDetail();
    else unpick();
    input.blur();
  }
};
document.addEventListener("pointerdown", (e) => {
  if (!e.target.closest("#home")) results.hidden = true;
});

resize();
setFrame(frame);
setParticles(state.particles);
showLayers();
setRange(MODELS[active()].hours);
icons();
showMode();
draw();
const middle = map.getCenter();
setHome(
  store.get("home", null) || {
    lat: middle.lat,
    lon: middle.lng,
    name: placeName(middle.lat, middle.lng).name,
  },
);
refresh();
