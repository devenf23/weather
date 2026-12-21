<script>
  export let p;
  export let date;
  export let location;
  // Approximate solar elevation at the selected point, independent of device time.
  function sunUp(d, loc) {
    const n = (+d - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400000;
    const decl = 0.409 * Math.sin((2 * Math.PI * (n - 81)) / 365.25),
      lat = (loc.lat * Math.PI) / 180;
    const ha =
      (((d.getUTCHours() + d.getUTCMinutes() / 60 - 12) * 15 + loc.lng) *
        Math.PI) /
      180;
    return (
      Math.sin(lat) * Math.sin(decl) +
        Math.cos(lat) * Math.cos(decl) * Math.cos(ha) >
      0
    );
  }
  $: light = sunUp(date, location);
  $: code =
    p.code ?? (p.rain > 0 ? 61 : p.clouds > 75 ? 3 : p.clouds > 20 ? 2 : 0);
  $: snow = (code >= 71 && code <= 77) || code === 85 || code === 86;
  $: storm = code >= 95;
  $: fog = code === 45 || code === 48;
  $: wet = code >= 51 && !snow;
  $: label = storm
    ? "Thunderstorms"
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
                : "Clear night";
</script>

<svg width="30" height="30" viewBox="0 0 32 32" role="img" aria-label={label}>
  <title>{label}</title>
  {#if code < 3 || code === 80 || code === 85}
    <g
      transform={code === 0
        ? "translate(16 15)"
        : "translate(11 11) scale(.83)"}
    >
      {#if light}
        <circle r="6.5" fill="#ffbe25" />
        {#each [0, 45, 90, 135, 180, 225, 270, 315] as a}<path
            d="M0 -9v-3"
            stroke="#f5a312"
            stroke-width="2"
            stroke-linecap="round"
            transform={"rotate(" + a + ")"}
          />{/each}
      {:else}
        <path d="M3 -10A10 10 0 1 0 10 4A10 10 0 0 1 3 -10" fill="#8b9dd3" />
      {/if}
    </g>
  {/if}
  {#if code > 0}
    <path
      d="M8 21a5 5 0 0 1 0-10 8 8 0 0 1 15 0 5 5 0 1 1 1 10Z"
      fill={wet || snow ? "#7589a4" : "#a0afc0"}
      stroke="#fff"
      stroke-width=".8"
    />
  {/if}
  {#if storm}<path d="M16 17h5l-5 6h4l-9 9 3-7h-4Z" fill="#ffc12e" />
  {:else if snow}<path
      d="M8 23v6m-3-3h6m5-1v6m-3-3h6m5-5v6m-3-3h6"
      stroke="#468ac4"
      stroke-width="2"
    />
  {:else if wet}<path
      d="M10 23l-2 4m9-4-3 6m10-6-2 4"
      stroke="#168feb"
      stroke-width="2.6"
      stroke-linecap="round"
    />
  {:else if fog}<path
      d="M4 24h24M8 28h16"
      stroke="#8397ad"
      stroke-width="2"
    />{/if}
</svg>
