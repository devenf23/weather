// Layer definitions, color ramps and unit conversion. Values are °C, m/s, mm, hPa, m, %.
const wind = [
  [0, 98, 113, 184],
  [1.3, 61, 110, 163],
  [2.6, 74, 148, 170],
  [3.9, 74, 146, 148],
  [5.1, 77, 142, 124],
  [7.7, 76, 164, 76],
  [10.3, 103, 164, 54],
  [12.9, 162, 135, 64],
  [15.4, 162, 109, 92],
  [18, 141, 63, 92],
  [20.6, 151, 75, 145],
  [25.7, 95, 100, 160],
  [30.9, 91, 136, 161],
  [45, 200, 200, 200],
];
const temp = [
  [-45, 115, 70, 105],
  [-32, 170, 120, 180],
  [-20.5, 149, 137, 212],
  [-15, 150, 209, 216],
  [-9.4, 128, 204, 197],
  [-5.3, 102, 179, 186],
  [-1.1, 95, 143, 197],
  [0.6, 75, 128, 148],
  [4.4, 80, 140, 61],
  [10, 122, 146, 28],
  [15.6, 171, 161, 14],
  [21.1, 223, 177, 6],
  [25.3, 243, 150, 6],
  [29.4, 236, 94, 21],
  [33.6, 190, 65, 18],
  [37.8, 138, 42, 10],
  [48, 71, 14, 0],
];
const rain = [
  [0, 111, 111, 111],
  [0.15, 111, 111, 111],
  [0.6, 60, 116, 160],
  [1.5, 65, 125, 170],
  [1.75, 62, 148, 171],
  [2, 62, 170, 172],
  [4.5, 62, 172, 172],
  [6, 55, 165, 134],
  [8, 70, 145, 61],
  [10, 124, 156, 61],
  [15, 171, 172, 62],
  [20, 170, 62, 63],
  [25, 180, 57, 116],
  [30, 174, 60, 163],
  [50, 100, 60, 170],
];
const waves = [
  [0, 80, 185, 195],
  [0.5, 50, 158, 186],
  [0.75, 48, 128, 164],
  [1, 48, 99, 142],
  [1.25, 52, 101, 166],
  [1.5, 56, 104, 192],
  [1.75, 56, 82, 169],
  [2, 57, 61, 143],
  [2.5, 104, 58, 172],
  [3, 170, 72, 190],
  [3.5, 160, 48, 110],
  [4, 134, 48, 48],
  [6, 194, 77, 91],
  [7.5, 192, 118, 105],
  [9, 192, 163, 157],
  [14, 230, 220, 215],
];
const humidity = [
  [0, 150, 85, 45],
  [30, 174, 110, 56],
  [40, 174, 147, 56],
  [50, 105, 174, 56],
  [65, 54, 175, 148],
  [80, 56, 157, 174],
  [85, 56, 142, 174],
  [90, 56, 132, 174],
  [95, 56, 111, 166],
  [100, 56, 70, 114],
];
const pressure = [
  [960, 60, 40, 110],
  [975, 20, 70, 130],
  [990, 0, 103, 148],
  [995, 0, 117, 147],
  [1000, 19, 134, 147],
  [1005, 72, 154, 152],
  [1010, 140, 178, 168],
  [1015, 177, 176, 156],
  [1020, 167, 141, 99],
  [1025, 163, 111, 63],
  [1030, 160, 81, 44],
  [1050, 110, 40, 25],
];
const clouds = [
  [0, 146, 130, 70],
  [25, 140, 128, 82],
  [45, 132, 132, 116],
  [65, 138, 145, 152],
  [80, 168, 173, 176],
  [92, 208, 209, 205],
  [100, 222, 222, 216],
];
const cape = [
  [0, 110, 110, 110],
  [200, 110, 118, 112],
  [500, 80, 145, 90],
  [1000, 125, 165, 50],
  [1500, 210, 175, 30],
  [2000, 220, 110, 35],
  [3000, 180, 45, 60],
  [5000, 160, 50, 160],
];
const visibility = [
  [0, 150, 60, 125],
  [1, 170, 80, 80],
  [3, 180, 130, 60],
  [6, 160, 165, 70],
  [10, 90, 150, 90],
  [20, 85, 135, 145],
  [40, 105, 125, 140],
];
const radar = [
  [0, 107, 107, 107],
  [10, 160, 153, 125],
  [14.9, 190, 180, 140],
  [15, 136, 221, 238],
  [20, 0, 163, 224],
  [30, 0, 85, 136],
  [34.9, 0, 71, 104],
  [35, 255, 238, 0],
  [40, 255, 170, 0],
  [45, 255, 68, 0],
  [50, 193, 0, 0],
  [54.9, 93, 0, 0],
  [55, 255, 170, 255],
  [64, 255, 78, 255],
];
export const U = "wind_u_component_10m",
  V = "wind_v_component_10m",
  T = "temperature_2m",
  P = "pressure_msl";
// "text" is the unit group. "ticks" are legend values in base units.
// A "live" layer shows observations and has no forecast fields.
export const LAYERS = {
  radar: {
    name: "Weather radar",
    icon: "radar",
    unit: "dbz",
    ramp: radar,
    vars: [],
    live: true,
    ticks: [10, 20, 30, 40, 50, 60],
  },
  wind: {
    name: "Wind",
    icon: "wind",
    unit: "wind",
    ramp: wind,
    vars: [U, V],
    value: (u, v) => Math.hypot(u, v),
    ticks: [0, 2.6, 5.1, 10.3, 15.4, 20.6, 30.9],
  },
  gust: {
    name: "Wind gusts",
    icon: "tornado",
    unit: "wind",
    ramp: wind,
    vars: ["wind_gusts_10m"],
    value: (g) => g,
    ticks: [0, 2.6, 5.1, 10.3, 15.4, 20.6, 30.9],
  },
  rain: {
    name: "Rain, snow",
    icon: "cloud-rain",
    unit: "rain",
    ramp: rain,
    vars: ["precipitation"],
    extra: "snowfall_water_equivalent",
    value: (p) => p,
    ticks: [1.5, 2, 5, 10, 20, 30],
  },
  temp: {
    name: "Temperature",
    icon: "thermometer",
    unit: "temp",
    ramp: temp,
    vars: [T],
    value: (t) => t,
    ticks: [-20, -10, 0, 10, 20, 30, 40],
  },
  clouds: {
    name: "Clouds",
    icon: "cloud",
    unit: "percent",
    ramp: clouds,
    vars: ["cloud_cover"],
    extra: "precipitation",
    value: (c) => c,
    ticks: [0, 25, 50, 75, 100],
  },
  waves: {
    name: "Waves",
    icon: "waves",
    unit: "height",
    ramp: waves,
    vars: ["wave_height"],
    value: (h) => h,
    ticks: [0.5, 1, 1.5, 2, 4, 6, 9],
  },
  pressure: {
    name: "Pressure",
    icon: "gauge",
    unit: "pressure",
    ramp: pressure,
    vars: [P],
    value: (p) => p,
    ticks: [990, 1000, 1010, 1020, 1030],
    more: true,
  },
  rh: {
    name: "Humidity",
    icon: "droplets",
    unit: "percent",
    ramp: humidity,
    vars: ["relative_humidity_2m"],
    value: (r) => r,
    ticks: [30, 50, 80, 90, 100],
    more: true,
  },
  cape: {
    name: "CAPE index",
    icon: "zap",
    unit: "cape",
    ramp: cape,
    vars: ["cape"],
    value: (c) => c,
    ticks: [0, 500, 1000, 2000, 5000],
    more: true,
  },
  visibility: {
    name: "Visibility",
    icon: "eye",
    unit: "distance",
    ramp: visibility,
    vars: ["visibility"],
    value: (v) => v / 1000,
    ticks: [1, 3, 6, 10, 20],
    more: true,
  },
};
export const WINDS = wind;

const UNITS = {
  temp: { "°C": (v) => v, "°F": (v) => v * 1.8 + 32 },
  wind: {
    kt: (v) => v * 1.943844,
    "m/s": (v) => v,
    "km/h": (v) => v * 3.6,
    mph: (v) => v * 2.236936,
  },
  rain: { mm: (v) => v, in: (v) => v / 25.4 },
  pressure: { hPa: (v) => v, inHg: (v) => v * 0.02953 },
  height: { m: (v) => v, ft: (v) => v * 3.28084 },
  distance: { km: (v) => v, mi: (v) => v * 0.621371 },
  dbz: { dBZ: (v) => v },
  percent: { "%": (v) => v },
  cape: { "J/kg": (v) => v },
};
const us = typeof navigator !== "undefined" && navigator.language === "en-US";
export const store = {
  get(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem("aero:" + key)) ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem("aero:" + key, JSON.stringify(value));
    } catch {}
  },
};
const chosen = store.get("units", {});
export const unitOptions = (group) => Object.keys(UNITS[group]);
export function unit(group) {
  const all = unitOptions(group);
  if (all.includes(chosen[group])) return chosen[group];
  return us && group !== "wind" && all.length > 1 ? all[1] : all[0];
}
export function setUnit(group, name) {
  chosen[group] = name;
  store.set("units", chosen);
}
export const convert = (group, v) => UNITS[group][unit(group)](v);
export function format(group, v) {
  if (v == null || v !== v) return "–";
  const n = convert(group, v),
    u = unit(group);
  if (group === "rain")
    return n < 0.005 ? "0" : n.toFixed(u === "in" ? 2 : n < 10 ? 1 : 0);
  if (group === "height") return n.toFixed(1);
  if (u === "inHg") return n.toFixed(2);
  if (group === "distance" && n < 10) return n.toFixed(1);
  return String(Math.round(n) || 0);
}
export function color(ramp, v) {
  let j = 0;
  while (j < ramp.length - 2 && v > ramp[j + 1][0]) j++;
  const a = ramp[j],
    b = ramp[j + 1],
    f = Math.max(0, Math.min(1, (v - a[0]) / (b[0] - a[0])));
  return [1, 2, 3].map((k) => Math.round(a[k] + (b[k] - a[k]) * f));
}
export const css = (ramp, v) => "rgb(" + color(ramp, v).join(",") + ")";
// Packed ABGR lookup table for the pixel loop.
const tables = new Map();
export function table(ramp) {
  let t = tables.get(ramp);
  if (!t) {
    const min = ramp[0][0],
      max = ramp.at(-1)[0],
      size = 2048,
      lut = new Uint32Array(size);
    for (let i = 0; i < size; i++) {
      const [r, g, b] = color(ramp, min + ((max - min) * i) / (size - 1));
      lut[i] = (255 << 24) | (b << 16) | (g << 8) | r;
    }
    t = { lut, min, scale: (size - 1) / (max - min), top: size - 1 };
    tables.set(ramp, t);
  }
  return t;
}
