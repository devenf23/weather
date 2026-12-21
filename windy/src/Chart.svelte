<script>
  import Conditions from "./Conditions.svelte";
  import { scale } from "./scale.js";
  export let forecast, index, imperial, date, location, choose, stamp;
  let scroller,
    wide = innerWidth >= 1180 && innerHeight >= 760;
  // Place the wide plot outside the scrolling Windy side pane.
  function dock(node, expanded) {
    const anchor = document.createComment("forecast");
    node.before(anchor);
    function update(open) {
      if (open) document.body.append(node);
      else anchor.after(node);
    }
    update(expanded);
    return {
      update,
      destroy() {
        node.remove();
        anchor.remove();
      },
    };
  }
  const step = 43;
  const wind = scale("wind");
  function windColor(v) {
    const c = wind?.rgba(v);
    return c ? "rgb(" + c.slice(0, 3).join(",") + ")" : "#365d85";
  }
  function plot(series) {
    const ts = series.map((p) => p.t);
    const lo = Math.min(...ts),
      hi = Math.max(...ts),
      span = Math.max(6, hi - lo);
    const peak = Math.max(1, ...series.map((p) => p.rainfall ?? 0));
    let path = "",
      itemsY;
    const items = series.map((p, i) => {
      const x = (i + 0.5) * step,
        y = 74 - (49 * (p.t - lo)) / span;
      path += i
        ? " C" +
          (x - step / 2) +
          " " +
          itemsY +
          " " +
          (x - step / 2) +
          " " +
          y +
          " " +
          x +
          " " +
          y
        : "M0 " + y + " H" + x;
      itemsY = y;
      return {
        p,
        x,
        y,
        bar: p.rainfall > 0 ? Math.max(1.5, (36 * p.rainfall) / peak) : 0,
      };
    });
    return {
      items,
      path: path + " H" + series.length * step,
      width: series.length * step,
    };
  }
  $: graph = plot(forecast);
  $: if (scroller && index >= 0)
    scroller.scrollLeft = Math.max(0, index * step - 2 * step);
</script>

{#if !wide}<button class="expand" on:click={() => (wide = true)}
    >Expand hourly chart ↗</button
  >{/if}
<div class="dock" use:dock={wide} class:wide>
  {#if wide}<div class="caption">
      <strong>WeatherNext 3 · {stamp(index)}</strong><button
        class="expand"
        on:click={() => (wide = false)}>Collapse ↘</button
      >
    </div>{/if}
  <div class="chart">
    <div class="axis">
      <span>Time</span><span>°{imperial ? "F" : "C"}</span><span
        >Rain<br />mm</span
      ><span>{imperial ? "mph" : "km/h"}</span><span>Wind</span>
    </div>
    <div class="scroll" bind:this={scroller} aria-label="Hourly forecast">
      <div class="track" style:width={graph.width + "px"}>
        <svg class="graph" width={graph.width} height="161" aria-hidden="true">
          <defs
            ><linearGradient id="aero-thermal" x1="0" x2="0" y1="0" y2="1"
              ><stop stop-color="#ffd675" /><stop
                offset=".56"
                stop-color="#ade6ad"
              /><stop offset="1" stop-color="#edf9fe" /></linearGradient
            ></defs
          >
          <path d={graph.path + " V129 H0Z"} fill="url(#aero-thermal)" />
          <path
            d={graph.path}
            stroke="#e7a345"
            fill="none"
            stroke-width="1.5"
          />
          {#each graph.items as item}
            {#if item.bar > 0}<rect
                x={item.x - 17}
                y={129 - item.bar}
                height={item.bar}
                width="34"
                rx="2"
                fill="#44a7ee"
              />{/if}
          {/each}
        </svg>
        {#each graph.items as item, i}
          {@const p = item.p}
          {@const d = date(i)}
          {@const midnight = !i || d.getHours() === 0}
          <button
            class:midnight
            aria-label={stamp(i)}
            aria-pressed={index === i}
            on:click={() => choose(i)}
            title={stamp(i)}
          >
            <span class="time"
              >{midnight && d.getHours() === 0
                ? d.toLocaleDateString("en-US", { weekday: "short" }) +
                  " " +
                  d.getDate()
                : String(d.getHours()).padStart(2, "0") +
                  ":" +
                  String(d.getMinutes()).padStart(2, "0")}</span
            >
            <span class="icon"><Conditions {p} date={d} {location} /></span>
            <b style:top={Math.max(49, item.y + 3) + "px"}
              >{Math.round(imperial ? p.t * 1.8 + 32 : p.t)}°</b
            >
            <span class="rain"
              >{p.rainfall == null
                ? "–"
                : p.rainfall > 0
                  ? p.rainfall.toFixed(1)
                  : "0"}</span
            >
            <span class="speed" style:background={windColor(p.speed)}
              >{Math.round(p.speed * (imperial ? 0.621371 : 1))}</span
            >
            <span
              class="dir"
              style:transform={"rotate(" + Math.atan2(p.u, -p.v) + "rad)"}
              >↑</span
            >
          </button>
        {/each}
      </div>
    </div>
  </div>
</div>

<style>
  .wide {
    position: fixed;
    z-index: 1100;
    bottom: 95px;
    left: 12px;
    right: 414px;
    background: #112238;
    color: white;
    padding: 8px 10px 10px;
    border-radius: 14px;
    box-shadow: 0 6px 30px #10253955;
  }
  .caption {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font: 13px system-ui;
    padding-left: 6px;
    gap: 6px;
  }
  .expand {
    font: 600 12px system-ui;
    color: #91eef4;
    background: transparent;
    border: none;
    cursor: pointer;
    padding: 7px 2px;
  }
  .wide .chart {
    margin-top: 5px;
  }
  @media (max-width: 900px) {
    .wide {
      left: 5px;
      right: 5px;
      bottom: auto;
      top: 8px;
    }
  }
  @media (max-height: 560px) {
    .wide {
      bottom: 4px;
      top: auto;
    }
  }
  .chart {
    margin-top: 9px;
    display: flex;
    overflow: hidden;
    background: #f5f8fc;
    color: #1a3550;
    border-radius: 10px;
    font: 11px/1.2 system-ui;
  }
  .scroll {
    overflow-x: auto;
    overflow-y: hidden;
    overscroll-behavior-x: contain;
    scrollbar-width: thin;
    flex: 1;
    min-width: 0;
  }
  .track {
    display: flex;
    height: 193px;
    position: relative;
  }
  .graph {
    position: absolute;
    left: 0;
    top: 0;
    max-width: none;
    pointer-events: none;
  }
  .axis {
    background: #e4ecf5;
    width: 41px;
    flex-shrink: 0;
    position: relative;
    text-align: center;
    font-size: 10px;
    font-weight: 600;
  }
  .axis span,
  button span,
  button b {
    position: absolute;
    left: 0;
    width: 100%;
    text-align: center;
  }
  .axis span:nth-child(1),
  .time {
    top: 5px;
  }
  .axis span:nth-child(2) {
    top: 65px;
  }
  .axis span:nth-child(3) {
    top: 117px;
  }
  .axis span:nth-child(4) {
    top: 148px;
  }
  .axis span:nth-child(5) {
    top: 173px;
  }
  .chart button {
    position: relative;
    display: block;
    box-sizing: border-box;
    flex: 0 0 43px;
    border: none;
    border-right: 1px solid #14274c0b;
    background: transparent;
    font: inherit;
    color: inherit;
    padding: 0;
    cursor: pointer;
    min-width: 0;
  }
  button.midnight {
    border-left: 1px solid #6e8fb2;
  }
  button:hover {
    background: #1e92f219;
  }
  button[aria-pressed="true"] {
    background: #1e92f215;
    box-shadow: inset 0 0 0 2px #0979dc;
  }
  .icon {
    top: 18px;
    filter: drop-shadow(0 1px 1px #ffffffc9);
  }
  b {
    font-size: 14px;
    text-shadow:
      0 0 4px white,
      0 0 4px white;
  }
  .rain {
    top: 130px;
    color: #045994;
    font-weight: 600;
  }
  .speed {
    top: 145px;
    color: white;
    text-shadow: 0 1px 3px #000;
    font-weight: bold;
    line-height: 20px;
  }
  .dir {
    top: 166px;
    font-size: 18px;
    font-weight: 800;
  }
</style>
