<script>
  import Chart from "./Chart.svelte";
  import { onMount, onDestroy } from "svelte";
  import { map } from "@windy/map";
  import store from "@windy/store";
  import { singleclick } from "@windy/singleclick";
  import bcast from "@windy/broadcast";
  import config from "./pluginConfig.ts";
  import { request, cooldown } from "../../weather.js";
  import { coordinate, overlay } from "./overlay.js";
  import { scale } from "./scale.js";
  const H = 3600000,
    start = Math.floor(Date.now() / H) * H;
  const end = new Date(start);
  end.setDate(end.getDate() + 15);
  end.setHours(0, 0, 0, 0);
  const last = Math.ceil((end.getTime() - start) / H) - 1;
  const date = (i) => new Date(start + i * H);
  const format = (i, opts) => date(i).toLocaleString(undefined, opts);
  const stamp = (i) =>
    format(i, {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  const hours = Array.from({ length: last + 1 }, (_, i) => i);
  const days = hours.filter(
    (i) => i === 0 || date(i).getDate() !== date(i - 1).getDate(),
  );
  let marker,
    layer,
    location,
    forecast,
    delay,
    retry,
    serial = 0;
  let mode = "off",
    motion = true,
    dayStrip,
    index = 0,
    message = "",
    mapStatus = "",
    err = false,
    mapError = false,
    imperial = false;
  $: valid =
    index >= 0 && index <= last && (!forecast || index < forecast.length);
  $: current = forecast?.[index];
  $: factor = imperial ? 0.621371 : 1;
  $: unit = imperial ? "mph" : "km/h";
  $: degrees = imperial ? "°F" : "°C";
  $: day = days.findLast((d) => d <= index);
  $: if (layer) layer.set(mode, index, motion);
  $: if (dayStrip && day != null)
    dayStrip.scrollLeft = Math.max(0, days.indexOf(day) - 2) * 70;
  const temp = (t, f) => Math.round(f ? t * 1.8 + 32 : t);
  const direction = (p) =>
    ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][
      Math.round((Math.atan2(-p.u, p.v) * 4) / Math.PI + 8) % 8
    ];
  function sync() {
    index = Math.round(((store.get("timestamp") || Date.now()) - start) / H);
  }
  function choose(i) {
    store.set("timestamp", start + i * H);
    index = i;
  }
  function failure() {
    const wait = cooldown();
    if (!wait) return "Weather unavailable. Try again.";
    clearTimeout(retry);
    retry = setTimeout(() => {
      if (err) load();
      if (mapError) layer?.refresh();
    }, wait + 500);
    return (
      "Rate limited. Retrying at " +
      new Date(Date.now() + wait).toLocaleTimeString()
    );
  }
  async function load() {
    clearTimeout(delay);
    const token = ++serial;
    err = false;
    message = "Updating forecast…";
    try {
      const result = await request(
        [location],
        start,
        last,
        () => token === serial,
      );
      if (token !== serial) return;
      forecast = result[0];
      message = "";
    } catch (e) {
      if (token === serial) {
        err = true;
        message = failure();
      }
    }
  }
  function select(p) {
    if (!p) return;
    const lat = Number(p.lat),
      lng = Number(p.lon ?? p.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    location = coordinate(lat, lng);
    if (!marker) {
      marker = L.marker([lat, lng], {
        draggable: true,
        icon: new L.DivIcon({
          className: "aero-wn3-marker",
          iconSize: [38, 38],
          iconAnchor: [19, 19],
          html: '<svg viewBox="0 0 38 38" width="38" height="38" fill="#11223b" stroke="white" stroke-width="2"><circle cx="19" cy="19" r="13"/><path d="M19 0v12m0 14v12M0 19h12m14 0h12"/><circle cx="19" cy="19" r="3" fill="#70e9ff"/></svg>',
        }),
      }).addTo(map);
      marker.on("dragend", () => select(marker.getLatLng()));
    } else marker.setLatLng([lat, lng]);
    serial++;
    forecast = null;
    message = "Updating forecast…";
    err = false;
    clearTimeout(delay);
    delay = setTimeout(load, 400);
  }
  export const onopen = (p) => select(p?.lat != null ? p : map.getCenter());
  onMount(() => {
    sync();
    layer = overlay(map, start, last, (msg, bad = false) => {
      mapError = bad;
      mapStatus = bad && cooldown() ? failure() : msg;
    });
    store.on("timestamp", sync);
    singleclick.on(config.name, select);
    if (!location) select(map.getCenter());
  });
  onDestroy(() => {
    serial++;
    clearTimeout(delay);
    clearTimeout(retry);
    store.off("timestamp", sync);
    singleclick.off(config.name, select);
    marker?.remove();
    layer?.destroy();
  });
</script>

<section class="plugin__content">
  <div
    class="plugin__title plugin__title--chevron-back"
    on:click={() => bcast.emit("rqstOpen", "menu")}
  >
    {config.title}
  </div>
  <div class="aero">
    <div class="top">
      <strong>WeatherNext 3</strong><button
        on:click={() => (imperial = !imperial)}>{degrees} · {unit}</button
      >
    </div>
    <div class="modes">
      {#each ["off", "temperature", "wind"] as choice, i}
        <button aria-pressed={mode === choice} on:click={() => (mode = choice)}
          >{["Point only", "Temperature", "Wind"][i]}</button
        >
      {/each}
    </div>
    {#if mode !== "off" && valid}
      <div class="scale" style:background={scale(mode)?.gradient}></div>
      <div class="ticks">
        {#each [0, 2, 4, 6] as t}<span
            >{mode === "wind"
              ? Math.round(t * 10 * factor) + " " + unit
              : temp(t * 10 - 20, imperial) + degrees}</span
          >{/each}
      </div>
      <button
        class="motion"
        aria-pressed={motion}
        on:click={() => (motion = !motion)}
        >Wind trails {motion ? "on" : "off"}</button
      >
      {#if mapStatus}<p role="status">
          {mapStatus}
          {#if mapError}<button on:click={() => layer.refresh()}
              >Retry map</button
            >{/if}
        </p>{/if}
    {/if}
    {#if location}
      <div class="loc">
        {location.lat.toFixed(3)}°, {location.wrap().lng.toFixed(3)}°
        <button on:click={() => select(map.getCenter())}>Use center</button>
      </div>
    {/if}
    {#if !valid}
      <p>
        Outside the available 15-day forecast. <button
          on:click={() => choose(0)}>Go to now</button
        >
      </p>
    {:else if message}
      <p role="status">
        {message}
        {#if err}<button on:click={load}>Retry</button>{/if}
      </p>
    {:else if current}
      <div class="summary">
        <div>{stamp(index)}<b>{temp(current.t, imperial)}{degrees}</b></div>
        <div>
          <strong
            >{direction(current)}
            {Math.round(current.speed * factor)}
            {unit}</strong
          ><br />{current.rain?.toFixed(1) ?? "—"} mm precip.
        </div>
      </div>
      <div class="days" bind:this={dayStrip} aria-label="15-day forecast">
        {#each days.filter((d) => d < forecast.length) as d}<button
            aria-pressed={day === d}
            on:click={() => choose(d)}
            >{d === 0 ? "Now" : format(d, { weekday: "short" })}
            {date(d).getDate()}</button
          >{/each}
      </div>
      <Chart {forecast} {index} {imperial} {date} {location} {choose} {stamp} />
    {/if}
    <p>
      Tap the map or drag the marker. Times are local to your device. Wind in {unit}.
    </p>
    <p>
      Google WeatherNext 3 ensemble mean via <a
        href="https://open-meteo.com/en/docs/google-weathernext3-api"
        target="_blank"
        rel="noreferrer">Open-Meteo</a
      >. Selected coordinates go to Open-Meteo. Map colors and wind trails are
      estimates. Windy’s own labels use its selected model.
    </p>
  </div>
</section>

<style>
  .aero {
    margin: 8px;
    padding: 16px;
    background: #112238;
    color: #f2f7ff;
    border-radius: 16px;
    font:
      14px/1.45 system-ui,
      sans-serif;
    max-height: 78vh;
    overflow: auto;
  }
  .aero button {
    border: 0;
    cursor: pointer;
    background: #273d56;
    color: inherit;
    border-radius: 8px;
    font: 600 12px system-ui;
    padding: 10px 6px;
    min-height: 36px;
    white-space: nowrap;
  }
  .aero button:hover {
    background: #415c78;
  }
  .aero button[aria-pressed="true"] {
    background: #7be6ef;
    color: #102841;
  }
  .top,
  .loc,
  .modes,
  .summary,
  .ticks,
  .days {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
  }
  .top strong {
    font-size: 19px;
    letter-spacing: -0.5px;
  }
  .modes,
  .days,
  .loc {
    margin-top: 12px;
  }
  .days {
    overflow-x: auto;
    padding-bottom: 5px;
  }
  .days button {
    flex: 0 0 66px;
  }
  .motion {
    margin-top: 8px;
  }
  .modes button {
    flex: 1;
  }
  .loc,
  .ticks,
  .aero p {
    font-size: 12px;
    color: #bbccdf;
  }
  .loc button {
    background: transparent;
    color: #7be6ef;
  }
  .scale {
    height: 6px;
    border-radius: 8px;
    margin: 14px 0 4px;
  }
  .summary {
    background: linear-gradient(120deg, #254e83, #176775);
    border-radius: 12px;
    padding: 14px;
  }
  .summary b {
    display: block;
    font-size: 32px;
    line-height: 1.2;
  }
  .summary div:last-child {
    text-align: right;
  }
  .aero p {
    margin: 12px 0 0;
  }
  .aero a {
    color: #7be6ef;
    text-decoration: underline;
  }
  @media (max-width: 650px) {
    .plugin__title {
      display: none;
    }
    .aero {
      max-height: 42vh;
      margin: 4px;
      padding: 10px;
    }
    .summary {
      padding: 8px;
    }
    .top strong {
      font-size: 16px;
    }
    .modes,
    .days,
    .loc {
      margin-top: 6px;
    }
  }
</style>
