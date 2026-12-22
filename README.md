# Aero

[Open the weather map](https://devenf23.github.io/weather/)

A weather map with a layout modeled on Windy. Drag to pan and click for the value at a point. The orange arrow opens the full forecast table and meteogram for that location. ECMWF and WeatherNext 3 run for 15 days and GFS for 16, counted from the start of the model run. Compare forecasts shows up to 18 models for the location on one time axis. Regional models appear only inside their area. The map timeline uses the device time zone. ECMWF and GFS tables use the time zone of the location. The address bar holds the layer, position and zoom, so a link reopens the same view.

Layers: wind, gusts, rain and snow, temperature, clouds, waves, pressure, humidity, CAPE and visibility. Click a unit in the legend or the table to change it.

## Development

Use Node 24, run `npm ci` and `npm run dev`. Run `npm run build` to regenerate the static site in `docs/`. GitHub Pages serves that directory from main. Run `npm test` with Microsoft Edge installed to check the build against live data.

| File          | Purpose                                                  |
| ------------- | -------------------------------------------------------- |
| `fields.js`   | Reads full-resolution map fields                         |
| `samples.js`  | Interpolates sampled WeatherNext 3 forecasts             |
| `basemap.js`  | Relief, water, borders, rivers and roads (MapLibre)      |
| `render.js`   | Draws weather, labels, isobars and particles             |
| `forecast.js` | Point forecasts, table, meteogram and icons              |
| `layers.js`   | Layers, color ramps and units                            |
| `main.js`     | Interface and state                                      |
| `weather.js`  | WeatherNext 3 client, shared with the plugin in `windy/` |

## Data

ECMWF IFS (9 km, or 25 km when zoomed out), ECMWF WAM and NOAA GFS maps come from [Open-Meteo's open data](https://github.com/open-meteo/open-data). The browser requests the region in view, then a coarser copy of its surroundings while idle, and caches both. Point forecasts use the Open-Meteo API.

[Google WeatherNext 3](https://open-meteo.com/en/docs/google-weathernext3-api) has no map files there. The app requests about 60 point forecasts per view and interpolates between them, so its map is much smoother than the model. Samples are cached for one hour and a pan requests only missing locations. During a rate limit, the app waits before retrying and estimates point forecasts from nearby samples. Run `node rate-limit.mjs` after building to simulate a 429 and check cache reuse.

The APIs are public and subject to [usage limits](https://open-meteo.com/en/terms). Forecasts are informational.

## Credits

Weather data by [Open-Meteo](https://open-meteo.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). City names and coordinates adapted from [GeoNames](https://www.geonames.org/) cities15000 under CC BY 4.0. Base map by [OpenFreeMap](https://openfreemap.org/), [© OpenMapTiles](https://www.openmaptiles.org/), data from [OpenStreetMap](https://www.openstreetmap.org/copyright). Relief by [© Mapterhorn](https://mapterhorn.com/attribution). Country names and fallback outlines from Natural Earth via world-atlas. Map fields are decoded with `@openmeteo/file-reader`, licensed GPL-2.0-only.
