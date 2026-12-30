// The comparison panel: one table per model on a shared time axis and scale.
import { COL, columns, table } from "./forecast.js";
import { store } from "./layers.js";

const pinned = store.get("pinnedModels", []),
  hidden = store.get("hiddenModels", []);
const toggle = (list, id) => {
  const i = list.indexOf(id);
  if (i < 0) list.push(id);
  else list.splice(i, 1);
};
export function pinModel(id) {
  toggle(pinned, id);
  store.set("pinnedModels", pinned);
}
export function hideModel(id) {
  toggle(hidden, id);
  store.set("hiddenModels", hidden);
}

function age(time) {
  const minutes = Math.max(0, Math.round((Date.now() - time) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return minutes + " min ago";
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? hours + " h ago" : Math.floor(hours / 24) + " days ago";
}
// Write the age of each model next to its name as soon as it is known.
export function showUpdates(pane, models) {
  for (const m of models)
    m.update.then((u) => {
      const el = pane.querySelector(`[data-model="${m.id}"] .updated`);
      if (!u || !el) return;
      const when = (time, zone) =>
        new Date(time).toLocaleString([], {
          weekday: "short",
          hour: "2-digit",
          minute: "2-digit",
          ...zone,
        });
      el.textContent = "Updated " + age(u.at);
      el.title = `Available since ${when(u.at)} your time. Model run: ${when(u.run, { timeZone: "UTC" })} UTC.`;
    });
}

const icon = (name) => `<i data-lucide="${name}"></i>`;
const rank = (m) => pinned.indexOf(m.id) + 1 || 99;
export function board(models, step, mode, now) {
  const shown = models
    .filter((m) => !hidden.includes(m.id))
    .sort((a, b) => rank(a) - rank(b))
    .map((m) => ({ ...m, cols: columns(m, step) }));
  const every = shown.flatMap((m) => m.cols),
    first = Math.min(...every.map((c) => c.time)),
    x = (time) => ((time - first) / (step * 3600000)) * COL;
  const cursor = every.length ? x(now) + COL / 2 : 0;
  const html = shown
    .map((m) => {
      const pin = pinned.includes(m.id);
      const sheet = m.cols.length ? table(m, step, mode, every) : null;
      const left = sheet ? x(m.cols[0].time) : 0;
      return `<section class="model" data-model="${m.id}"><h2>${m.name}<small>${m.note}${m.estimated ? " · estimated from nearby samples" : ""}</small><small class="updated"></small><button data-hide="${m.id}" aria-label="Hide ${m.name}">${icon("eye-off")}<span>Hide this model</span></button><button data-pin="${m.id}" aria-label="${pin ? "Unpin" : "Pin"} ${m.name}" aria-pressed="${pin}">${icon("pin")}<span>${pin ? "Unpin" : "Pin to top"}</span></button></h2>${
        sheet
          ? `<div class="strip-row"><div class="rows">${sheet.legend}</div><div class="shift" style="padding-left:${left}px">${sheet.html}<i class="cursor" style="left:${cursor}px"></i></div></div>`
          : `<p>Forecast unavailable. The request limit may be reached.</p>`
      }</section>`;
    })
    .join("");
  const off = models.filter((m) => hidden.includes(m.id));
  const more = off.length
    ? `<div class="hidden-models"><span>Hidden models:</span>${off.map((m) => `<button data-hide="${m.id}" aria-label="Show ${m.name}">${icon("eye")}${m.name}</button>`).join("")}</div>`
    : "";
  // A fixed width lets the browser skip the layout of models out of view.
  const width = every.length
    ? x(Math.max(...every.map((c) => c.time))) + COL
    : 0;
  return {
    html:
      `<div class="stack ${mode}"><div class="lane" style="width:calc(var(--rows) + ${width}px)">${html}</div></div>` +
      more +
      '<div class="rail"><i></i></div>',
    cursor,
  };
}
