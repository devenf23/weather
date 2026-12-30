// The map under the weather: relief, water, borders, roads, streets and radar.
// MapLibre draws it again on every frame, so lines stay sharp at any zoom.
import { Map as Base, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { mesh } from "topojson-client";
import world from "world-atlas/countries-50m.json";

setWorkerUrl(workerUrl);
// Zooms here are one lower than in Leaflet, because MapLibre tiles are 512 px.
const byZoom = (...stops) => ["interpolate", ["linear"], ["zoom"], ...stops];
const line = (id, source, color, width, rest = {}) => ({
  id,
  type: "line",
  source: "osm",
  "source-layer": source,
  ...rest,
  layout: { "line-join": "round", ...rest.layout },
  paint: { "line-color": color, "line-width": width, ...rest.paint },
});
const land = ["!=", ["get", "maritime"], 1];
const level = (n) => ["all", ["==", ["get", "admin_level"], n], land];
const ocean = ["==", ["get", "class"], "ocean"];
const road = (...classes) => ["match", ["get", "class"], classes, true, false];
// Street maps show roads as white bands with a dark edge.
const MAIN = road("motorway", "trunk", "primary", "secondary", "tertiary"),
  MINOR = road("minor", "service");
const FONT = ["Noto Sans Regular"];
const label = (id, source, size, rest) => ({
  id,
  type: "symbol",
  source: "osm",
  "source-layer": source,
  ...rest,
  layout: {
    "text-field": ["coalesce", ["get", "name:latin"], ["get", "name"]],
    "text-font": FONT,
    "text-size": size,
    ...rest.layout,
  },
  paint: {
    "text-color": "#1d1d1d",
    "text-halo-color": "#ffffffd0",
    "text-halo-width": 1.3,
  },
});
const { countries } = world.objects;
const style = {
  version: 8,
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: {
    osm: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
    relief: {
      type: "raster-dem",
      tiles: ["https://tiles.mapterhorn.com/{z}/{x}/{y}.webp"],
      encoding: "terrarium",
      tileSize: 512,
      maxzoom: 12,
    },
    spare: { type: "geojson", data: mesh(world, countries) },
  },
  layers: [
    {
      id: "land",
      type: "background",
      paint: { "background-color": "#ececec" },
    },
    {
      id: "relief",
      type: "hillshade",
      source: "relief",
      paint: {
        "hillshade-exaggeration": byZoom(1, 0.55, 5, 0.6, 10, 0.45),
        "hillshade-shadow-color": "#1c1c1c",
        "hillshade-highlight-color": "#ffffff",
        "hillshade-accent-color": "#3a3a3a",
      },
    },
    {
      id: "parks",
      type: "fill",
      source: "osm",
      "source-layer": "landcover",
      minzoom: 10,
      filter: road("wood", "grass"),
      paint: {
        "fill-color": "#cfd6c8",
        "fill-opacity": byZoom(10, 0, 12, 0.7),
      },
    },
    {
      id: "water",
      type: "fill",
      source: "osm",
      "source-layer": "water",
      paint: { "fill-color": "#dcdcdc" },
    },
    // Radar frames go in here, below every line.
    line(
      "rivers",
      "waterway",
      "#2c4a5c",
      byZoom(4, 0.4, 7, 0.9, 10, 1.6, 14, 2),
      {
        filter: ["==", ["get", "class"], "river"],
        paint: {
          "line-opacity": byZoom(3, 0, 4.5, 0.45, 8, 0.6, 11, 0.6, 13, 0.15),
        },
      },
    ),
    line("streets", "transportation", "#3f3f3f", byZoom(8, 0.4, 10, 0.9), {
      minzoom: 7.5,
      filter: road("primary", "secondary"),
      paint: { "line-opacity": byZoom(7.5, 0, 9, 0.4, 10, 0.4, 11.5, 0) },
    }),
    line("roads", "transportation", "#303030", byZoom(5, 0.5, 10, 1.7), {
      minzoom: 4.5,
      filter: road("motorway", "trunk"),
      paint: { "line-opacity": byZoom(4.5, 0, 6.5, 0.45, 10, 0.45, 11.5, 0) },
    }),
    // ---- Streets, for close views ----
    {
      id: "buildings",
      type: "fill",
      source: "osm",
      "source-layer": "building",
      minzoom: 13,
      paint: {
        "fill-color": "#c4c4c4",
        "fill-outline-color": "#9c9c9c",
        "fill-opacity": byZoom(13, 0, 14, 0.8),
      },
    },
    line("streams", "waterway", "#2c4a5c", byZoom(11, 0.5, 15, 2), {
      minzoom: 11,
      filter: road("stream", "canal"),
      paint: { "line-opacity": 0.5 },
    }),
    line("rails", "transportation", "#4a4a4a", byZoom(10, 0.5, 15, 1.6), {
      minzoom: 10,
      filter: road("rail"),
      paint: { "line-dasharray": [4, 2], "line-opacity": 0.6 },
    }),
    line("runways", "aeroway", "#a8a8a8", byZoom(10, 1, 15, 22), {
      minzoom: 10,
      filter: road("runway", "taxiway"),
    }),
    line("paths", "transportation", "#5c5c5c", byZoom(13, 0.6, 15, 1.4), {
      minzoom: 13,
      filter: road("path", "track"),
      paint: { "line-dasharray": [2, 1.5], "line-opacity": 0.6 },
    }),
    line(
      "minor-edge",
      "transportation",
      "#6a6a6a",
      byZoom(11, 0.6, 13, 3, 15, 10),
      {
        minzoom: 11,
        filter: MINOR,
        layout: { "line-cap": "round" },
        paint: { "line-opacity": byZoom(11, 0, 12.5, 0.7) },
      },
    ),
    line(
      "main-edge",
      "transportation",
      "#4a4a4a",
      byZoom(10, 1.4, 12, 4, 15, 16),
      {
        minzoom: 10,
        filter: MAIN,
        layout: { "line-cap": "round" },
        paint: { "line-opacity": byZoom(10, 0, 11, 0.8) },
      },
    ),
    line(
      "minor-fill",
      "transportation",
      "#ffffff",
      byZoom(12, 0.6, 13, 1.8, 15, 8),
      {
        minzoom: 12,
        filter: MINOR,
        layout: { "line-cap": "round" },
      },
    ),
    line(
      "main-fill",
      "transportation",
      "#ffffff",
      byZoom(10, 0.4, 12, 2.4, 15, 13.5),
      {
        minzoom: 10.5,
        filter: MAIN,
        layout: { "line-cap": "round" },
        paint: { "line-opacity": byZoom(10.5, 0, 11.5, 1) },
      },
    ),
    line("lakes", "water", "#141c14", byZoom(2, 0.3, 6, 0.8, 10, 1.1), {
      filter: ["!", ocean],
      paint: { "line-opacity": byZoom(2, 0.3, 5, 0.65) },
    }),
    line("states", "boundary", "#141c14", byZoom(2, 0.5, 5, 0.9, 10, 1.6), {
      filter: level(4),
      paint: { "line-opacity": byZoom(1.5, 0, 3, 0.55, 6, 0.75) },
    }),
    line("halo", "boundary", "#000000", byZoom(2, 2, 6, 4.5), {
      filter: level(2),
      paint: { "line-opacity": 0.13 },
    }),
    line("borders", "boundary", "#0c120c", byZoom(1, 0.8, 5, 1.5, 10, 2.4), {
      filter: level(2),
      paint: { "line-opacity": 0.85 },
    }),
    line("shore", "water", "#000000", byZoom(2, 2.5, 6, 4.5), {
      filter: ocean,
      paint: { "line-opacity": 0.15 },
    }),
    line("coast", "water", "#0c120c", byZoom(1, 0.9, 6, 1.5), {
      filter: ocean,
      paint: { "line-opacity": 0.85 },
    }),
    label("street-names", "transportation_name", byZoom(12, 10, 15, 13), {
      minzoom: 12,
      layout: { "symbol-placement": "line" },
    }),
    // Larger places are drawn by the app, with their temperature.
    label("villages", "place", byZoom(10, 10.5, 14, 14), {
      minzoom: 10,
      filter: road("village", "hamlet", "neighbourhood", "quarter"),
      layout: { "text-padding": 12 },
    }),
    // Coarse outlines that ship with the app, for when tiles are unavailable.
    {
      id: "spare",
      type: "line",
      source: "spare",
      layout: { visibility: "none" },
      paint: { "line-color": "#141c14", "line-width": 1.2 },
    },
  ],
};

let base = null,
  styled = false;
// ---- Radar ----
// Each frame is a raster layer. Changing its opacity swaps frames at once.
const NIGHT = { land: "#6b6b6b", water: "#565656" },
  DAY = { land: "#ececec", water: "#dcdcdc" };
let radar = { on: false, host: "", paths: [], shown: "", all: false };
const frameId = (path) => "radar" + path;
function radarSource(tail) {
  return {
    type: "raster",
    tiles: [radar.host + tail],
    tileSize: 512,
    maxzoom: 7,
  };
}
// The scheme's pale colors need a darker map.
export function radarView(on) {
  radar.on = on;
  drawRadar();
}
// "all" also loads the frames that are not shown.
export function setRadar(host, paths, shown, all) {
  if (!base) throw Error("Radar needs WebGL");
  Object.assign(radar, { host, paths, shown, all });
  drawRadar();
}
function drawRadar() {
  if (!styled) return;
  const { on, paths, shown, all } = radar,
    { land, water } = on ? NIGHT : DAY;
  base.setPaintProperty("land", "background-color", land);
  base.setPaintProperty("water", "fill-color", water);
  base.setLayoutProperty("parks", "visibility", on ? "none" : "visible");
  const wanted = new Set(on ? (all ? paths : [shown]) : []);
  for (const { id } of base.getStyle().layers)
    if (id.startsWith("radar/") && !wanted.has(id.slice(5))) {
      base.removeLayer(id);
      base.removeSource(id);
    }
  if (on && radar.host && !base.getLayer("coverage")) {
    if (!base.getSource("coverage"))
      base.addSource(
        "coverage",
        radarSource("/v2/coverage/0/512/{z}/{x}/{y}/0/0_0.png"),
      );
    base.addLayer(
      {
        id: "coverage",
        type: "raster",
        source: "coverage",
        paint: { "raster-opacity": 0.4 },
      },
      "rivers",
    );
  } else if (!on && base.getLayer("coverage")) base.removeLayer("coverage");
  for (const path of wanted) {
    const id = frameId(path),
      opacity = path === shown ? 0.88 : 0;
    if (!path) continue;
    if (base.getLayer(id)) base.setPaintProperty(id, "raster-opacity", opacity);
    else {
      base.addSource(id, radarSource(path + "/512/{z}/{x}/{y}/2/1_1.png"));
      base.addLayer(
        {
          id,
          type: "raster",
          source: id,
          paint: {
            "raster-opacity": opacity,
            "raster-opacity-transition": { duration: 0 },
            "raster-fade-duration": 0,
          },
        },
        "rivers",
      );
    }
  }
}
// Resolves when the tiles of a frame are loaded.
export function radarReady(path) {
  const ready = () =>
    !radar.on ||
    (base.getSource(frameId(path)) && base.isSourceLoaded(frameId(path)));
  return new Promise((done) => {
    const look = () => (ready() ? done() : setTimeout(look, 50));
    look();
  });
}

const states = new Map();
// Follow the Leaflet map and draw at once, so both show the same position.
export function syncBase(center, zoom) {
  if (!base) return;
  base.jumpTo({ center: [center.lng, center.lat], zoom: zoom - 1 });
  base.redraw();
}
// "found" runs when more state names are known.
export function startBase(center, zoom, found) {
  try {
    base = new Base({
      container: "base",
      style,
      center: [center.lng, center.lat],
      zoom: zoom - 1,
      minZoom: 0,
      interactive: false,
      attributionControl: false,
      // Leaflet already limits the view.
      transformConstrain: (center, zoom) => ({ center, zoom: zoom ?? 0 }),
    });
  } catch (err) {
    // Without WebGL the weather still works, on a plain background.
    console.error(err);
    return;
  }
  base.once("style.load", () => {
    styled = true;
    if (radar.on) drawRadar();
  });
  // Until the first map tile arrives, a failure means there are no borders.
  let mapped = false;
  const spare = (on) =>
    base.getLayer("spare") &&
    base.setLayoutProperty("spare", "visibility", on ? "visible" : "none");
  base.on("sourcedata", ({ sourceId, tile }) => {
    if (mapped || sourceId !== "osm" || tile?.state !== "loaded") return;
    mapped = true;
    spare(false);
  });
  base.on("error", ({ error, sourceId }) => {
    console.error(error);
    if (!mapped && (!sourceId || sourceId === "osm")) spare(true);
  });
  base.on("idle", () => {
    const before = states.size;
    for (const { properties: p, geometry } of base.querySourceFeatures("osm", {
      sourceLayer: "place",
      filter: road("state", "province"),
    })) {
      const name = p.name_en || p["name:latin"] || p.name,
        [lon, lat] = geometry.coordinates,
        key = name + Math.round(lon / 3) + "," + Math.round(lat / 3);
      if (name && !states.has(key))
        states.set(key, { key, name, lon, lat, rank: p.rank ?? 6 });
    }
    if (states.size > before)
      found([...states.values()].sort((a, b) => a.rank - b.rank));
  });
}
