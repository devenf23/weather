// Live weather radar: the newest RainViewer frames, their timeline and point values.
import { radarReady, radarView, setRadar } from "./basemap.js";

const $ = (s) => document.querySelector(s);
const INDEX = "https://api.rainviewer.com/public/weather-maps.json",
  // A new frame appears every 10 minutes. The index itself is tiny.
  POLL = 60000,
  // The free tiles stop at zoom 7. That is about 600 m per pixel, which is as
  // fine as the radar composite itself.
  TOP = 7;

let host = "",
  frames = [],
  at = 0,
  on = false,
  playing = 0,
  timer,
  checked = 0,
  changed = () => {};
const newest = () => at === frames.length - 1;

async function update() {
  const reply = await fetch(INDEX, { cache: "no-cache" });
  if (!reply.ok) throw Error("Radar unavailable");
  const data = await reply.json(),
    past = data.radar?.past;
  if (!past?.length) throw Error("Radar unavailable");
  checked = Date.now();
  if (past.at(-1).path === frames.at(-1)?.path) return;
  // Stay on the newest frame, or on the time that was chosen.
  const live = !frames.length || newest(),
    time = frames[at]?.time;
  host = data.host;
  frames = past;
  const same = frames.findIndex((f) => f.time === time);
  at = live ? frames.length - 1 : Math.max(0, same);
}
function show() {
  clock();
  if (!on || !frames.length) return;
  // Other frames load only while they are needed, to limit requests.
  setRadar(
    host,
    frames.map((f) => f.path),
    frames[at].path,
    playing > 0 || !newest(),
  );
  changed();
}
function clock() {
  if (!frames.length) return;
  const f = frames[at],
    time = new Date(f.time * 1000).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    }),
    ago = Math.max(0, Math.round(Date.now() / 60000 - f.time / 60)),
    text = `${time} · ${ago} min ago`;
  const range = $("#radar input");
  range.max = frames.length - 1;
  range.value = at;
  range.ariaValueText = text;
  $("#radar output").textContent = text;
  $("#radar-live").ariaPressed = newest() && !playing;
}
async function tick() {
  clearTimeout(timer);
  if (!on) return;
  if (!document.hidden) {
    try {
      const before = frames.at(-1)?.path;
      await update();
      if (on && frames.at(-1).path !== before) show();
      else clock();
    } catch (err) {
      // Keep the last picture. The clock shows its age.
      console.info(err);
      clock();
    }
  }
  if (on) schedule();
}
function schedule() {
  clearTimeout(timer);
  timer = setTimeout(tick, POLL);
}
document.addEventListener("visibilitychange", () => {
  if (on && !document.hidden && Date.now() - checked > POLL) tick();
});

// "onChange" runs when another frame shows.
export async function openRadar(onChange) {
  changed = onChange;
  const first = !on;
  on = true;
  if (!first && frames.length) return;
  $("#radar").hidden = false;
  radarView(true);
  if (Date.now() - checked > POLL) await update();
  if (!on) return;
  if (first) at = frames.length - 1;
  show();
  schedule();
}
export function closeRadar() {
  if (!on) return;
  on = false;
  stop();
  clearTimeout(timer);
  $("#radar").hidden = true;
  radarView(false);
}
function stop() {
  playing = 0;
  $("#radar-play").classList.remove("on");
  $("#radar-play").ariaLabel = "Play radar";
}
function seek(i) {
  at = Math.max(0, Math.min(frames.length - 1, i));
  show();
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
$("#radar-play").onclick = async () => {
  if (playing) {
    stop();
    return show();
  }
  if (!frames.length) return;
  const run = (playing = performance.now());
  $("#radar-play").classList.add("on");
  $("#radar-play").ariaLabel = "Pause radar";
  if (newest()) at = 0;
  while (playing === run) {
    show();
    // Hold each frame until its tiles are there, but never get stuck on one.
    await Promise.race([radarReady(frames[at].path), wait(2500)]);
    // Rest on the newest frame before the loop starts over.
    await wait(newest() ? 1400 : 260);
    if (playing === run) at = newest() ? 0 : at + 1;
  }
};
$("#radar input").oninput = (e) => {
  stop();
  seek(+e.target.value);
};
$("#radar-live").onclick = () => {
  stop();
  seek(frames.length - 1);
};

// ---- Values ----
// Anchors of the "Universal Blue" color scheme: dBZ, red, green, blue, alpha.
// https://www.rainviewer.com/api/color-schemes.html
const RAIN = [
  [
    [0, 130, 123, 105, 73],
    [5, 146, 136, 113, 100],
    [10, 206, 192, 135, 150],
    [14, 222, 208, 151, 190],
  ],
  [
    [15, 136, 221, 238, 255],
    [20, 0, 163, 224, 255],
    [25, 0, 119, 170, 255],
    [30, 0, 85, 136, 255],
    [34, 0, 71, 104, 255],
  ],
  [
    [35, 255, 238, 0, 255],
    [40, 255, 170, 0, 255],
    [44, 255, 129, 0, 255],
  ],
  [
    [45, 255, 68, 0, 255],
    [50, 193, 0, 0, 255],
    [54, 93, 0, 0, 255],
  ],
  [
    [55, 255, 170, 255, 255],
    [64, 255, 78, 255, 255],
  ],
  [
    [65, 255, 255, 255, 255],
    [74, 255, 255, 255, 255],
  ],
];
const SNOW = [
  [
    [-10, 207, 255, 255, 0],
    [10, 191, 255, 255, 255],
    [25, 95, 159, 255, 255],
    [40, 47, 111, 255, 255],
    [55, 0, 63, 255, 255],
    [75, 0, 0, 255, 255],
  ],
];
const colors = [
  [RAIN, false],
  [SNOW, true],
].flatMap(([parts, snow]) =>
  parts.flatMap((part) => {
    const list = [];
    for (let v = part[0][0]; v <= part.at(-1)[0]; v++) {
      const j = Math.max(
          1,
          part.findIndex((p) => p[0] >= v),
        ),
        [a, b] = [part[j - 1], part[j]],
        f = (v - a[0]) / (b[0] - a[0]);
      list.push({
        v,
        snow,
        rgba: [1, 2, 3, 4].map((k) => a[k] + (b[k] - a[k]) * f),
      });
    }
    return list;
  }),
);
const tiles = new Map();
function pixels(url) {
  let job = tiles.get(url);
  if (!job) {
    job = (async () => {
      const reply = await fetch(url);
      if (!reply.ok) throw Error("Radar unavailable");
      const image = await createImageBitmap(await reply.blob(), {
          premultiplyAlpha: "none",
        }),
        pen = new OffscreenCanvas(image.width, image.height).getContext("2d", {
          willReadFrequently: true,
        });
      pen.drawImage(image, 0, 0);
      return pen.getImageData(0, 0, image.width, image.height);
    })();
    tiles.set(url, job);
    job.catch(() => tiles.delete(url));
    if (tiles.size > 24) tiles.delete(tiles.keys().next().value);
  }
  return job;
}
async function pixel(path, tail, lat, lon) {
  const n = 2 ** TOP,
    x = ((((lon + 180) / 360) % 1) + 1) % 1,
    y = (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;
  if (!(y >= 0 && y < 1)) return [0, 0, 0, 0];
  const tx = Math.floor(x * n),
    ty = Math.floor(y * n),
    { data, width } = await pixels(
      `${host}${path}/512/${TOP}/${tx}/${ty}/${tail}.png`,
    ),
    px = Math.floor((x * n - tx) * width),
    py = Math.floor((y * n - ty) * width),
    i = (py * width + px) * 4;
  return data.subarray(i, i + 4);
}
// The reflectivity at a point, null where it is dry, undefined out of range.
export async function radarAt(lat, lon) {
  if (!frames.length) return undefined;
  const c = await pixel(frames[at].path, "2/1_1", lat, lon);
  if (c[3] > 8) {
    let best,
      least = Infinity;
    for (const k of colors) {
      const d = k.rgba.reduce((sum, v, i) => sum + (v - c[i]) ** 2, 0);
      if (d < least) [best, least] = [k, d];
    }
    return best;
  }
  const mask = await pixel("/v2/coverage/0", "0/0_0", lat, lon);
  return mask[3] > 20 ? undefined : null;
}
