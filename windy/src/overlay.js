import { mapField } from "./mapField.js";
import store from "@windy/store";
import { flow } from "./flow.js";
import { scale } from "./scale.js";
import { request } from "../../weather.js";
export function coordinate(lat, lng) {
  return {
    lat,
    lng,
    wrap() {
      return { lng: ((((lng + 180) % 360) + 360) % 360) - 180 };
    },
  };
}
// World fractions keep the cache aligned across pans and longitude wraps.
function mercator(lat) {
  return (
    (1 -
      Math.asinh(
        Math.tan((Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 180),
      ) /
        Math.PI) /
    2
  );
}
export function overlay(map, start, last, notify) {
  const canvas = document.createElement("canvas");
  canvas.className = "aero-wn3-field";
  canvas.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;opacity:1;z-index:1";
  const paint = canvas.getContext("2d");
  const raster = document.createElement("canvas");
  const ctx = raster.getContext("2d");
  let mode = "off",
    time = 0,
    serial = 0,
    timer,
    stopFlow,
    display,
    animate = true,
    savedParticles,
    field;
  const temporary = { doNotSaveToCloud: true, doNotStore: true };
  function restore() {
    if (savedParticles && store.get("particlesAnim") === "off")
      store.set("particlesAnim", savedParticles, temporary);
    savedParticles = undefined;
  }
  function clear() {
    restore();
    serial++;
    clearTimeout(timer);
    timer = null;
    stopFlow?.();
    display?.remove();
    display = null;
    stopFlow = null;
    canvas.remove();
    field = null;
  }
  function render() {
    stopFlow?.();
    display?.remove();
    display = null;
    stopFlow = null;
    if (!field || time < 0 || time > last || mode === "off") {
      restore();
      canvas.remove();
      return;
    }
    const { samples, cols, rows, x0, y0, dx, dy } = field;
    if (samples.some((series) => !series[time])) {
      restore();
      canvas.remove();
      notify("No WeatherNext 3 data for this hour.");
      return;
    }
    notify("");
    const w = raster.width,
      h = raster.height;
    const img = ctx.createImageData(w, h);
    const wind = mode === "wind";
    function sample(x, y) {
      const a = x0 + x * dx,
        b = y0 + y * dy;
      const i =
        Math.min(cols - 2, Math.floor(a)) +
        Math.min(rows - 2, Math.floor(b)) * cols;
      const fx = a % 1,
        fy = b % 1;
      const A = samples[i][time],
        B = samples[i + 1][time],
        C = samples[i + cols][time],
        D = samples[i + cols + 1][time];
      const mix = (k) =>
        (A[k] * (1 - fx) + B[k] * fx) * (1 - fy) +
        (C[k] * (1 - fx) + D[k] * fx) * fy;
      return {
        v: wind ? mix("speed") : mix("t"),
        u: mix("u"),
        south: mix("v"),
      };
    }
    const color = scale(mode);
    if (!color) {
      clear();
      notify("Windy color scales unavailable");
      return;
    }
    for (let i = 0; i < w * h; i++) {
      const { v } = sample(i % w, Math.floor(i / w));
      const [r, g, b] = color.rgba(v);
      img.data[4 * i] = r;
      img.data[4 * i + 1] = g;
      img.data[4 * i + 2] = b;
      img.data[4 * i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    paint.drawImage(raster, 0, 0, canvas.width, canvas.height);
    display = mapField(map, canvas);
    const current = store.get("particlesAnim");
    if (current === "on" || current === "intensive") {
      savedParticles = current;
      store.set("particlesAnim", "off", temporary);
    }
    if (animate)
      stopFlow = flow(
        canvas,
        (x, y) => sample((x * w) / canvas.width, (y * h) / canvas.height),
        savedParticles === "intensive",
        display.update,
      );
  }
  async function refresh() {
    clear();
    if (mode === "off" || time < 0 || time > last) return;
    const token = serial;
    notify("Loading map…");
    try {
      const { x: w, y: h } = map.getSize();
      if (!w || !h) return;
      const nw = map.containerPointToLatLng([0, 0]),
        se = map.containerPointToLatLng([w, h]);
      const north = mercator(nw.lat),
        south = mercator(se.lat);
      const height = south - north,
        width = (height * w) / h;
      if (!(height > 0)) throw Error("Use the flat map for overlays");
      const n = 2 ** Math.floor(Math.log2(5 / Math.max(width, height)));
      const left = ((nw.lng + 180) / 360) * n,
        top = north * n;
      const x0 = left - Math.floor(left),
        y0 = top - Math.floor(top);
      const cols = Math.ceil(x0 + width * n) + 1,
        rows = Math.ceil(y0 + height * n) + 1;
      const coords = Array.from({ length: cols * rows }, (_, i) => {
        const x = (Math.floor(left) + (i % cols)) / n,
          y = (Math.floor(top) + Math.floor(i / cols)) / n;
        return coordinate(
          (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI,
          x * 360 - 180,
        );
      });
      const samples = await request(
        coords,
        start,
        last,
        () => token === serial,
      );
      if (token !== serial) return;
      canvas.width = w;
      canvas.height = h;
      raster.width = Math.ceil(w / 3);
      raster.height = Math.ceil(h / 3);
      field = {
        samples,
        cols,
        rows,
        x0,
        y0,
        dx: (width * n) / raster.width,
        dy: (height * n) / raster.height,
      };
      notify("");
      render();
    } catch (err) {
      if (token === serial) notify(err.message, true);
    }
  }
  function schedule() {
    clear();
    if (mode !== "off") timer = setTimeout(refresh, 900);
  }
  map.on("movestart", clear);
  map.on("moveend", schedule);
  map.on("resize", schedule);
  return {
    set(next, i, motion) {
      animate = motion;
      const wasInvalid = time < 0 || time > last;
      mode = next;
      time = i;
      if (mode === "off") {
        clear();
        notify("");
      } else if (field) render();
      else if (wasInvalid || !timer) refresh();
    },
    refresh,
    destroy() {
      clear();
      map.off("movestart", clear);
      map.off("moveend", schedule);
      map.off("resize", schedule);
    },
  };
}
