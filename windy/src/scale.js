import colors from "@windy/colors";

// Windy uses kelvin and m/s. Open-Meteo returns Celsius and km/h.
export function scale(mode) {
  const wind = mode === "wind";
  const native = colors?.[wind ? "wind" : "temp"];
  if (!native?.RGBA) return null;
  const rgba = (value) => native.RGBA(wind ? value / 3.6 : value + 273.15);
  const stops = Array.from({ length: 121 }, (_, i) => {
    const [r, g, b] = rgba(i / 2 - (wind ? 0 : 20));
    return "rgb(" + r + "," + g + "," + b + ")";
  });
  return { rgba, gradient: "linear-gradient(90deg," + stops.join(",") + ")" };
}
