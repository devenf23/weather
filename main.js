import { request, cooldown } from "./weather.js";
import L from "leaflet";
import { mesh } from "topojson-client";
import world from "world-atlas/countries-50m.json";
import cities from "./cities.json";
import {
  createIcons,
  Search,
  Wind,
  Thermometer,
  Settings,
  LocateFixed,
  Plus,
  Minus,
  ArrowRight,
  Layers,
  Clock3,
  Play,
  Pause,
  X,
  Navigation,
  Droplet,
} from "lucide";
const $ = (s) => document.querySelector(s),
  icons = () =>
    createIcons({
      icons: {
        Search,
        Wind,
        Thermometer,
        Settings,
        LocateFixed,
        Plus,
        Minus,
        ArrowRight,
        Layers,
        Clock3,
        Play,
        Pause,
        X,
        Navigation,
        Droplet,
      },
    });
const map = L.map("map", {
  zoomControl: false,
  attributionControl: false,
  zoomAnimation: false,
  zoomSnap: 0.25,
  minZoom: Math.max(2, Math.ceil(Math.log2(innerWidth / 256))),
  maxZoom: 11,
  doubleClickZoom: false,
}).setView([48.8566, 2.3522], innerWidth < 730 ? 5.25 : 5.5);
L.tileLayer(
  "https://services.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}",
  { opacity: 0.42, maxNativeZoom: 12 },
).addTo(map);
const ctx = (id) => $(id).getContext("2d"),
  heat = ctx("#heat"),
  lines = ctx("#lines"),
  labels = ctx("#labels"),
  flow = ctx("#flow");
const project = ([lon, lat]) => map.project([lat, lon], 0);
const borders = new Path2D();
for (const line of mesh(world, world.objects.countries).coordinates) {
  line.forEach((p, i) => {
    const { x, y } = project(p);
    if (i) borders.lineTo(x, y);
    else borders.moveTo(x, y);
  });
}
const names = new Intl.DisplayNames("en", { type: "region" });
const H = 3600000,
  start = Math.floor(Date.now() / H) * H,
  range = $("#track input"),
  days = $("#days");
const date = (i) => new Date(start + i * H),
  day = (i) => date(i).toLocaleDateString("en", { weekday: "short" }),
  hour = (i) => String(date(i).getHours()).padStart(2, "0");
const groups = [];
for (let i = 0; i < 120; i++) {
  if (!i || date(i).getDate() !== date(i - 1).getDate()) groups.push([]);
  groups.at(-1).push(i);
}
const times = groups.slice(0, 5),
  last = times.at(-1).at(-1);
range.max = last;
let W,
  Ht,
  origin,
  z,
  grid,
  point,
  wind = false,
  index = 0,
  timer,
  debounce,
  revision = 0,
  detailDay = 0;
const clamp = (v, min, max) => Math.max(min, Math.min(v, max));
const temp = (t) => Math.round($("#degrees").value === "°C" ? t : t * 1.8 + 32);
const speed = (v) =>
  Math.round(v * [1, 0.621371, 1 / 3.6][$("#speed").selectedIndex]);
const unit = () => (wind ? $("#speed").value : $("#degrees").value);
const reading = (v, isWind = wind) =>
  isWind ? speed(v.speed) : temp(v.t) + "°";
const colors = [
  "#7751bc",
  "#5563d7",
  "#3386ed",
  "#21bde4",
  "#31d6b7",
  "#90da72",
  "#f5da51",
  "#ff9841",
  "#f05242",
  "#c52963",
];
const stops = () =>
  wind
    ? [0, 5, 10, 15, 20, 25, 30, 40, 55, 75]
    : [-20, -10, -5, 0, 5, 10, 15, 20, 30, 40];
const rgb = colors.map((c) =>
  c
    .slice(1)
    .match(/../g)
    .map((n) => parseInt(n, 16)),
);
function legend() {
  const ticks = stops(),
    format = wind ? speed : temp;
  $("#legend").innerHTML =
    "<b>" +
    unit() +
    '</b><div class="scale"><i style="background:linear-gradient(to top,' +
    colors.join(",") +
    ')"></i><div>' +
    ticks
      .reverse()
      .map((n) => "<span>" + format(n) + "</span>")
      .join("") +
    "</div></div>";
}
function size() {
  W = innerWidth;
  Ht = innerHeight;
  for (const c of [heat, lines, labels, flow]) {
    const d = c === heat || c === flow ? 1 : Math.min(devicePixelRatio, 2);
    c.canvas.width = W * d;
    c.canvas.height = Ht * d;
    c.setTransform(d, 0, 0, d, 0, 0);
  }
  timeline();
}
function position() {
  z = map.getZoom();
  origin = map.project(map.getCenter(), z).subtract([W / 2, Ht / 2]);
}
const wrap = (x) => ((((x + 180) % 360) + 360) % 360) - 180;
function nearest() {
  const p = map.getCenter().wrap();
  let best = Infinity,
    city;
  for (const c of cities) {
    let dy = c[1] - p.lat;
    if (Math.abs(dy) > 1) continue;
    const dist =
      dy ** 2 + (wrap(c[2] - p.lng) * Math.cos((p.lat * Math.PI) / 180)) ** 2;
    if (dist < best) {
      best = dist;
      city = c;
      if (dist < 0.001) break;
    }
  }
  $("#place").textContent = best < 0.13 ? city[0] : "Map point";
  $("#country").textContent =
    best < 0.13
      ? names.of(city[3])
      : p.lat.toFixed(2) + "°, " + p.lng.toFixed(2) + "°";
}
function status(msg) {
  $("#status").hidden = !msg;
  $("#status").textContent = msg || "";
}
let retryTimer,
  failed = false,
  approximate = false;
function report(err) {
  failed = true;
  const wait = cooldown();
  if (!wait) {
    status(err.message + " · Retry");
    return;
  }
  const when = new Date(Date.now() + wait).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  status("Weather request limit reached. Retrying at " + when);
  clearTimeout(retryTimer);
  retryTimer = setTimeout(
    () => {
      if (!document.hidden) update();
    },
    Math.min(wait + 300, 2147483647),
  );
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && failed && !cooldown()) update();
});
function inGrid(x, y) {
  if (!grid) return false;
  const k = 2 ** (grid.zoom - z);
  const a = (origin.x + x) * k - grid.corner.x,
    b = (origin.y + y) * k - grid.corner.y;
  return (
    a >= 0 &&
    a <= grid.dx * (grid.n - 1) &&
    b >= 0 &&
    b <= grid.dy * (grid.m - 1)
  );
}
async function update() {
  position();
  const rev = ++revision;
  const current = () => rev === revision;
  failed = false;
  approximate = false;
  status("");
  const center = map.getCenter();
  // Snap to world coordinates so a pan only needs the newly visible rows or columns.
  const zoom = z,
    worldSize = 256 * 2 ** zoom;
  const step =
    worldSize / 2 ** Math.floor(Math.log2((5 * worldSize) / Math.max(W, Ht)));
  const corner = L.point(
    Math.floor(origin.x / step) * step,
    Math.floor(origin.y / step) * step,
  );
  const n = Math.ceil((origin.x + W - corner.x) / step) + 1;
  const m = Math.ceil((origin.y + Ht - corner.y) / step) + 1;
  const coords = Array.from({ length: n * m }, (_, i) =>
    map.unproject(corner.add([(i % n) * step, Math.floor(i / n) * step]), zoom),
  );
  try {
    const result = await request([center], start, last, current);
    if (!current()) return;
    point = result[0];
    card();
    detail();
  } catch (err) {
    if (!current()) return;
    report(err);
  }
  try {
    const values = await request(coords, start, last, current);
    if (!current()) return;
    grid = { n, m, dx: step, dy: step, corner, zoom, values };
  } catch (err) {
    if (!current()) return;
    report(err);
    if (!inGrid(W / 2, Ht / 2)) grid = null;
  }
  if (!point && inGrid(W / 2, Ht / 2)) {
    approximate = true;
    point = Array.from({ length: last + 1 }, (_, i) =>
      sample(W / 2, Ht / 2, i),
    );
  }
  draw();
  detail();
}
function sample(x, y, at = index) {
  const { n, m, dx, dy, corner, zoom, values } = grid,
    k = 2 ** (zoom - z);
  const a = clamp(((origin.x + x) * k - corner.x) / dx, 0, n - 1.001),
    b = clamp(((origin.y + y) * k - corner.y) / dy, 0, m - 1.001);
  const i = Math.floor(a) + n * Math.floor(b),
    fx = a % 1,
    fy = b % 1;
  const A = values[i][at],
    B = values[i + 1][at],
    C = values[i + n][at],
    D = values[i + n + 1][at];
  const mix = (p) =>
    (A[p] * (1 - fx) + B[p] * fx) * (1 - fy) +
    (C[p] * (1 - fx) + D[p] * fx) * fy;
  return {
    t: mix("t"),
    speed: mix("speed"),
    u: mix("u"),
    v: mix("v"),
    rain: mix("rain"),
  };
}
const raster = document.createElement("canvas"),
  rc = raster.getContext("2d");
function shade() {
  const w = (raster.width = Math.ceil(W / 5)),
    h = (raster.height = Math.ceil(Ht / 5)),
    img = rc.createImageData(w, h),
    ticks = stops();
  for (let i = 0; i < w * h; i++) {
    const x = (i % w) * 5,
      y = Math.floor(i / w) * 5;
    if (!inGrid(x, y)) continue;
    const p = sample(x, y),
      value = wind ? p.speed : p.t;
    let j = 0;
    while (j < 8 && value > ticks[j + 1]) j++;
    const f = clamp((value - ticks[j]) / (ticks[j + 1] - ticks[j]), 0, 1);
    for (let c = 0; c < 3; c++)
      img.data[i * 4 + c] = rgb[j][c] * (1 - f) + rgb[j + 1][c] * f;
    img.data[i * 4 + 3] = 255;
  }
  rc.putImageData(img, 0, 0);
  heat.clearRect(0, 0, W, Ht);
  heat.drawImage(raster, 0, 0, W, Ht);
}
function draw() {
  position();
  if (grid) shade();
  else heat.clearRect(0, 0, W, Ht);
  lines.clearRect(0, 0, W, Ht);
  labels.clearRect(0, 0, W, Ht);
  flow.clearRect(0, 0, W, Ht);
  const scale = 2 ** z;
  lines.save();
  lines.translate(-origin.x, -origin.y);
  lines.scale(scale, scale);
  for (
    let i = Math.floor(origin.x / (256 * scale));
    i <= Math.floor((origin.x + W) / (256 * scale));
    i++
  ) {
    lines.save();
    lines.translate(256 * i, 0);
    lines.lineWidth = 1.25 / scale;
    lines.strokeStyle = "#0c283fa6";
    lines.stroke(borders);
    lines.restore();
  }
  lines.restore();
  const taken = [],
    small = W < 730;
  labels.textAlign = "center";
  labels.shadowColor = "#122342";
  labels.shadowBlur = 4;
  labels.shadowOffsetY = 1;
  labels.fillStyle = "white";
  for (const c of cities) {
    const p = project([c[2], c[1]]),
      y = p.y * scale - origin.y;
    if (y < 0 || y > Ht) continue;
    let x = p.x * scale - origin.x;
    x -= Math.round((x - W / 2) / (256 * scale)) * 256 * scale;
    const half = Math.max(22, c[0].length * 4.2);
    if (x < half || x > W - half || y < (small ? 82 : 101) || y > Ht - 137)
      continue;
    if (x + half > W - 88 && (y < 285 || y > Ht - 465)) continue;
    if ((x + half > W - 112 && y < 130) || (x - half < 158 && y > Ht - 214))
      continue;
    if (
      (Math.abs(x - W / 2) < half + 106 &&
        y > Ht / 2 - 185 &&
        y < Ht / 2 - 3) ||
      (Math.abs(x - W / 2) < half + 34 && Math.abs(y - Ht / 2) < 47)
    )
      continue;
    if (
      taken.some(
        ([a, b]) =>
          Math.abs(x - a) < (small ? 101 : 126) &&
          Math.abs(y - b) < (small ? 73 : 83),
      )
    )
      continue;
    taken.push([x, y]);
    labels.font = "600 " + (small ? 12 : 14) + "px Inter Variable, sans-serif";
    labels.fillText(c[0], x, y);
    labels.fillText(c[0], x, y);
    if (inGrid(x, y)) {
      labels.font =
        "700 " + (small ? 15 : 17) + "px Inter Variable, sans-serif";
      labels.fillText(reading(sample(x, y)), x, y + 19);
    }
  }
  card();
}
function card() {
  const p = point?.[index];
  $("#value").innerHTML = p
    ? (approximate ? "≈" : "") +
      reading(p) +
      "<em>" +
      unit().replace("°", "") +
      "</em>"
    : failed
      ? "—"
      : "…";
}
let particles = [],
  prev = 0;
function animate(now) {
  requestAnimationFrame(animate);
  if (!grid || !$("#animation").checked || now - prev < 32) return;
  prev = now;
  flow.globalCompositeOperation = "destination-out";
  flow.fillStyle = "#0003";
  flow.fillRect(0, 0, W, Ht);
  flow.globalCompositeOperation = "source-over";
  flow.beginPath();
  for (let i = 0; i < (W * Ht) / 370; i++) {
    let p = particles[i];
    if (!p || p.life-- <= 0 || p.x < 0 || p.y < 0 || p.x > W || p.y > Ht)
      p = particles[i] = {
        x: Math.random() * W,
        y: Math.random() * Ht,
        life: Math.random() * 50,
      };
    if (!inGrid(p.x, p.y)) continue;
    const s = sample(p.x, p.y),
      k = 3 / (17 + s.speed);
    flow.moveTo(p.x, p.y);
    p.x += s.u * k;
    p.y += s.v * k;
    flow.lineTo(p.x, p.y);
  }
  flow.strokeStyle = wind ? "#ffffffa8" : "#ffffff61";
  flow.lineWidth = 1.2;
  flow.stroke();
}
function timeline() {
  days.innerHTML = times
    .map(
      (g, i) =>
        '<button style="left:' +
        Math.max(2, ((g[0] + g.at(-1)) * 50) / last) +
        '%" class="' +
        (g.includes(index) ? "active" : "") +
        '" data-day="' +
        i +
        '">' +
        (i
          ? day(g[0]) + (W > 730 ? " " + date(g[0]).getDate() : "")
          : "Today") +
        "</button>",
    )
    .join("");
  $("#hours").innerHTML = times
    .flat()
    .filter((i) => date(i).getHours() % (W < 730 ? 12 : W < 1100 ? 6 : 3) === 0)
    .map(
      (i) =>
        '<span style="left:' + (100 * i) / last + '%">' + hour(i) + "</span>",
    )
    .join("");
  $("output").textContent = day(index) + " " + hour(index) + ":00";
  $("output").style.left =
    "min(" + (100 * index) / last + "%, calc(100% - 24px))";
  range.value = index;
}
function seek(i) {
  index = +i;
  timeline();
  draw();
}
function stop() {
  clearInterval(timer);
  timer = null;
  $("#play").innerHTML = '<i data-lucide="play"></i>';
  $("#play").ariaLabel = "Play forecast";
  icons();
}
$("#play").onclick = () => {
  if (timer) return stop();
  timer = setInterval(() => seek((index + 1) % (last + 1)), 650);
  $("#play").ariaLabel = "Pause forecast";
  $("#play").innerHTML = '<i data-lucide="pause"></i>';
  icons();
};
range.oninput = () => {
  stop();
  seek(range.value);
};
days.onclick = (e) => {
  if (e.target.dataset.day) {
    stop();
    seek(times[e.target.dataset.day][0]);
  }
};
$("#now").onclick = () => {
  stop();
  seek(0);
};
function detail() {
  const panel = $("#detail");
  if (panel.hidden) return;
  panel.innerHTML =
    '<div class="reading"><strong>' +
    $("#place").textContent +
    ' · Forecast</strong><button aria-label="Close forecast"><i data-lucide="x"></i></button></div>';
  panel.querySelector("button").onclick = closeDetail;
  if (!point) {
    panel.append(
      failed
        ? "Forecast unavailable. Check the map for retry details."
        : "Loading forecast…",
    );
    icons();
    return;
  }
  if (approximate) panel.append("Estimated from nearby cached forecasts");
  panel.insertAdjacentHTML(
    "beforeend",
    '<div class="strip">' +
      times
        .map((g, i) => {
          const t = g.map((k) => temp(point[k].t));
          return (
            '<button class="' +
            (i === detailDay ? "on" : "") +
            '" data-detail="' +
            i +
            '">' +
            (i ? day(g[0]) : "Today") +
            "<small>" +
            Math.max(...t) +
            "° / " +
            Math.min(...t) +
            "°</small></button>"
          );
        })
        .join("") +
      '</div><div class="strip hour">' +
      times[detailDay]
        .map((k) => {
          const p = point[k];
          return (
            '<button data-time="' +
            k +
            '">' +
            hour(k) +
            ":00<b>" +
            reading(p, false) +
            '</b><span><i data-lucide="navigation" style="transform:rotate(' +
            ((Math.atan2(p.u, -p.v) * 180) / Math.PI - 45) +
            'deg)"></i>' +
            speed(p.speed) +
            " " +
            $("#speed").value +
            '</span><span><i data-lucide="droplet"></i>' +
            (p.rain?.toFixed(1) ?? "—") +
            " mm</span></button>"
          );
        })
        .join("") +
      "</div>",
  );
  icons();
  panel.querySelectorAll("[data-detail]").forEach(
    (b) =>
      (b.onclick = () => {
        detailDay = +b.dataset.detail;
        detail();
      }),
  );
  panel.querySelectorAll("[data-time]").forEach(
    (b) =>
      (b.onclick = () => {
        seek(b.dataset.time);
        closeDetail();
      }),
  );
  const selected = panel.querySelector('[data-time="' + index + '"]');
  if (selected) selected.parentElement.scrollLeft = selected.offsetLeft - 24;
}
function closeDetail() {
  $("#detail").hidden = true;
  $("footer").hidden = false;
  $("#card").hidden = false;
}
$("#forecast").onclick = () => {
  stop();
  detailDay = times.findIndex((g) => g.includes(index));
  $("#detail").hidden = false;
  $("footer").hidden = true;
  $("#card").hidden = true;
  detail();
};
function layer(v) {
  wind = v;
  $("#temp").classList.toggle("on", !v);
  $("#wind").classList.toggle("on", v);
  legend();
  draw();
  detail();
}
$("#temp").onclick = () => layer(false);
$("#wind").onclick = () => layer(true);
$("#settings").onclick = () => ($("#options").hidden = !$("#options").hidden);
$("#options").onchange = () => layer(wind);
$("#plus").onclick = () => map.zoomIn();
$("#minus").onclick = () => map.zoomOut();
$("#locate").onclick = () =>
  navigator.geolocation.getCurrentPosition(
    (p) => map.setView([p.coords.latitude, p.coords.longitude], 8),
    () => status("Location unavailable · Dismiss"),
  );
$("#status").onclick = () => {
  status("");
  update();
};
const input = $(".search input"),
  results = $("#results");
input.oninput = () => {
  const q = input.value.trim().toLowerCase();
  results.replaceChildren();
  results.hidden = !q;
  if (!q) return;
  for (const c of cities
    .filter((c) => c[0].toLowerCase().startsWith(q))
    .sort(
      (a, b) =>
        (a[0].length === q.length ? 0 : 1) - (b[0].length === q.length ? 0 : 1),
    )
    .slice(0, 5)) {
    const b = document.createElement("button");
    b.textContent = c[0] + ", " + names.of(c[3]);
    b.onclick = () => {
      map.setView([c[1], c[2]], 7, { animate: false });
      results.hidden = true;
      input.value = "";
      input.blur();
    };
    results.append(b);
  }
  if (!results.childElementCount) results.textContent = "No cities found";
};
document.onkeydown = (e) => {
  if (e.key === "/" && document.activeElement !== input) {
    e.preventDefault();
    input.focus();
  }
  if (e.key === "Enter" && document.activeElement === input)
    results.querySelector("button")?.click();
  if (e.key === "Escape") {
    results.hidden = true;
    $("#options").hidden = true;
    closeDetail();
    input.blur();
  }
};
document.addEventListener("pointerdown", (e) => {
  if (!e.target.closest(".search")) results.hidden = true;
  if (!e.target.closest("#options,#settings")) $("#options").hidden = true;
});
map.on("click", (e) => map.panTo(e.latlng, { animate: false }));
map.on("movestart", () => {
  clearTimeout(debounce);
  revision++;
  failed = false;
  point = null;
  card();
  closeDetail();
});
let frame;
map.on("move", () => {
  if (!frame)
    frame = requestAnimationFrame(() => {
      frame = null;
      draw();
      nearest();
    });
});
map.on("moveend", () => {
  position();
  nearest();
  clearTimeout(debounce);
  debounce = setTimeout(update, 750);
});
map.on("resize", () => {
  size();
  draw();
});
$("#animation").checked = !matchMedia("(prefers-reduced-motion: reduce)")
  .matches;
size();
stop();
legend();
nearest();
draw();
update();
requestAnimationFrame(animate);
document.fonts.ready.then(draw);
