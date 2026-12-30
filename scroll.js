// Scrolling for the forecast tables: one direction at a time, with a glide.
let gliding = 0;
const still = () => {
  cancelAnimationFrame(gliding);
  gliding = 0;
};
const calm = matchMedia("(prefers-reduced-motion: reduce)");

// Drag with the mouse. Touch keeps the browser's own scrolling. "across" moves
// sideways and "down" moves up and down. The first pixels decide which.
export function dragScroll(e, across, down, begun) {
  still();
  if (e.pointerType !== "mouse" || e.button) return;
  if (e.target.closest("button, .rail") || !across) return;
  // Leave the scrollbars alone.
  if (down && e.clientX > down.getBoundingClientRect().left + down.clientWidth)
    return;
  let pane = null,
    prop,
    axis,
    from,
    speed = 0,
    last = 0,
    time = 0;
  const move = (ev) => {
    if (!pane) {
      const x = Math.abs(ev.clientX - e.clientX),
        y = Math.abs(ev.clientY - e.clientY);
      if (Math.max(x, y) < 5) return;
      const sideways = !down || x >= y;
      pane = sideways ? across : down;
      prop = sideways ? "scrollLeft" : "scrollTop";
      axis = sideways ? "clientX" : "clientY";
      from = pane[prop] + ev[axis];
      last = ev[axis];
      time = ev.timeStamp;
      begun?.();
      return;
    }
    pane[prop] = from - ev[axis];
    const dt = ev.timeStamp - time;
    if (dt > 0) {
      const f = Math.min(1, dt / 40);
      speed += ((last - ev[axis]) / dt - speed) * f;
      last = ev[axis];
      time = ev.timeStamp;
    }
  };
  const end = (ev) => {
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", end);
    removeEventListener("pointercancel", end);
    // A pause before the release means that no glide is wanted.
    if (!pane || ev.timeStamp - time > 60 || calm.matches) return;
    let at = pane[prop],
      then = performance.now();
    const glide = (now) => {
      const dt = Math.min(now - then, 50);
      then = now;
      at += speed * dt;
      speed *= Math.exp(-dt / 325);
      pane[prop] = at;
      const stuck = Math.abs(pane[prop] - at) > 2;
      gliding =
        Math.abs(speed) > 0.02 && !stuck && pane.isConnected
          ? requestAnimationFrame(glide)
          : 0;
    };
    gliding = requestAnimationFrame(glide);
  };
  addEventListener("pointermove", move);
  addEventListener("pointerup", end);
  addEventListener("pointercancel", end);
}

// Trackpads report both directions at once. Follow only the stronger one until
// the gesture ends or clearly turns.
export function lockWheel(down, across) {
  let axis = null,
    x = 0,
    y = 0,
    time = 0;
  down.addEventListener(
    "wheel",
    (e) => {
      still();
      const strip = across();
      if (e.ctrlKey || !strip || !e.cancelable) return;
      const unit = e.deltaMode === 1 ? 16 : 1,
        fresh = e.timeStamp - time > 140;
      time = e.timeStamp;
      if (fresh) x = y = 0;
      x = x * 0.8 + Math.abs(e.deltaX);
      y = y * 0.8 + Math.abs(e.deltaY);
      if (fresh || !axis) axis = x > y ? "x" : "y";
      else if (axis === "x" ? y > x * 3 : x > y * 3)
        axis = axis === "x" ? "y" : "x";
      // A plain wheel step is already in one direction. The browser animates it.
      if (axis === "y" ? !e.deltaX : !e.deltaY) return;
      e.preventDefault();
      if (axis === "x") strip.scrollLeft += e.deltaX * unit;
      else down.scrollTop += e.deltaY * unit;
    },
    { passive: false },
  );
}

// The strip is taller than the window, so its own scrollbar would be far below.
export function bindRail(strip, rail) {
  const thumb = rail.firstElementChild;
  const share = () => strip.clientWidth / strip.scrollWidth;
  const show = () => {
    thumb.style.width = share() * 100 + "%";
    thumb.style.left = (100 * strip.scrollLeft) / strip.scrollWidth + "%";
    rail.style.visibility = share() < 1 ? "" : "hidden";
  };
  show();
  strip.addEventListener("scroll", show, { passive: true });
  rail.onpointerdown = (e) => {
    if (e.button) return;
    e.preventDefault();
    still();
    const scale = strip.scrollWidth / rail.clientWidth,
      box = thumb.getBoundingClientRect();
    // A press beside the thumb brings it to the pointer.
    if (e.clientX < box.left || e.clientX > box.right)
      strip.scrollLeft += (e.clientX - box.left - box.width / 2) * scale;
    const from = strip.scrollLeft;
    rail.setPointerCapture(e.pointerId);
    rail.onpointermove = (ev) =>
      (strip.scrollLeft = from + (ev.clientX - e.clientX) * scale);
    rail.onpointerup = rail.onpointercancel = () => (rail.onpointermove = null);
  };
}
