# Aero · WeatherNext 3 for Windy

A private Windy plugin with a draggable marker, hourly forecast and optional temperature and animated wind overlays. Uses the official [Windy plugin template](https://github.com/windycom/windy-plugin-template) and the weather client in the parent directory.

## Try on your desktop

1. From this directory, run `npm ci --ignore-scripts` with Node 24 on first setup, then `npm run build`.
2. Run `npm run preview` and keep the terminal open. This serves only the compiled plugin on this computer. After a restart, run the same command again.
3. Sign in at [Windy developer mode](https://www.windy.com/developer-mode), enter `http://127.0.0.1:9998/plugin.js` and click **Install & open plugin**. Choose **Go to now** if Windy's time is outside the forecast window.
4. Select a point on the map, drag the marker, or choose **Use center**. Tap a forecast hour to change Windy's time. Choose **Temperature** or **Wind** on the flat map to load the overlay. The unit button switches between metric and imperial temperature and wind. Precipitation stays in mm.

## Private installation on mobile

The localhost URL is for development on this computer. Windy hosts installable plugins.

1. Push the plugin directory, shared weather.js and .github/workflows/publish-windy.yml to your GitHub repository.
2. Create a **Windy Plugins API** key at [Windy](https://api.windy.com/keys). Save it as the GitHub Actions repository secret `WINDY_API_KEY`. Keep the key out of source files.
3. Run **Publish private Windy plugin** from the repository's Actions page. Copy the Windy installation URL from the publish step. Each subsequent upload needs a higher version in src/pluginConfig.ts and package.json.
4. Use the installation URL while signed in to Windy. Sign in with the same account on mobile. See [Windy's publishing guide](https://docs.windy-plugins.com/getting-started/publishing-plugin.html).

## Data and limits

The [Open-Meteo ensemble API](https://open-meteo.com/en/docs/google-weathernext3-api) supplies Google's WeatherNext 3 ensemble mean. The plugin requests the selected coordinates directly. Overlay mode also sends a coarse, grid-aligned sample of the viewport for local interpolation. No tile backend is required. The overlay and legend use Windy color scales. WeatherNext 3 vectors drive the plugin's own particle trails on both layers. The plugin temporarily turns off Windy particles during rendering and restores the previous setting when the overlay closes. Windy labels remain tied to the underlying model.

Samples are cached by coordinate for one hour in browser storage, with expired entries pruned on later use. Rate-limited requests wait for a cooldown. The public service has [usage limits](https://open-meteo.com/en/terms). Forecasts cover the remainder of today and 14 more calendar days where model data is available, displayed in device time.

## Checks

Run `npm run build` to produce dist/plugin.min.js and the metadata. For the integration test, first install the parent project's dependencies with `npm ci` in the repository root. Then run `npm test` here. The test uses Edge, live forecasts, Leaflet and simulated Windy events at desktop and mobile widths. Check the plugin in Windy's signed-in developer mode before publication, especially the Leaflet GL overlay position and timeline.

