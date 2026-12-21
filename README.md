# Aero

[Open the weather map](https://devenf23.github.io/weather/)

Pan the map or tap a point to place it under the crosshair. Open the forecast for hourly temperature, wind and precipitation. The timeline covers the rest of today and four more days in the device time zone. Today's high and low cover the remaining hours only.

## Development

Use Node 24, run `npm ci` and `npm run dev`. Run `npm run build` to regenerate the static site in `docs/`. GitHub Pages serves that directory from main. Run `npm test` with Microsoft Edge installed to check the build against the live API.

## Data

[Google WeatherNext 3 via Open-Meteo](https://open-meteo.com/en/docs/google-weathernext3-api) supplies the ensemble mean. The color layer, city readings and animated wind use an interpolated viewport grid. The crosshair requests its own forecast from the nearest model grid cell. The place label describes a nearby city. This app uses the public API and is subject to its usage limits. Forecasts are informational.

City names and coordinates adapted from [GeoNames](https://www.geonames.org/) cities15000 under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Boundaries from Natural Earth via world-atlas. Terrain from Esri World Hillshade, USGS and NOAA.
