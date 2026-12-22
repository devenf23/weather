// The map under the weather: relief, water, borders, rivers and roads.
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
const { countries } = world.objects;
const style = {
  version: 8,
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
      id: "water",
      type: "fill",
      source: "osm",
      "source-layer": "water",
      paint: { "fill-color": "#dcdcdc" },
    },
    line("rivers", "waterway", "#2c4a5c", byZoom(4, 0.4, 7, 0.9, 10, 1.6), {
      filter: ["==", ["get", "class"], "river"],
      paint: { "line-opacity": byZoom(3, 0, 4.5, 0.45, 8, 0.6) },
    }),
    line("streets", "transportation", "#3f3f3f", byZoom(8, 0.4, 10, 0.9), {
      minzoom: 7.5,
      filter: road("primary", "secondary"),
      paint: { "line-opacity": byZoom(7.5, 0, 9, 0.4) },
    }),
    line("roads", "transportation", "#303030", byZoom(5, 0.5, 10, 1.7), {
      minzoom: 4.5,
      filter: road("motorway", "trunk"),
      paint: { "line-opacity": byZoom(4.5, 0, 6.5, 0.45) },
    }),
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

let base = null;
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
  base.on("error", ({ error }) => {
    console.error(error);
    if (!mapped) spare(true);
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
