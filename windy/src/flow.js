// Advect each particle through the interpolated 10 m vector field.
// x points east and y points south, matching weather.js.
export function flow(surface, sample, intensive, update) {
  const w = surface.width,
    h = surface.height;
  const trails = document.createElement("canvas");
  trails.className = "aero-wn3-trails";
  trails.width = w;
  trails.height = h;
  trails.style.cssText = surface.style.cssText;
  trails.style.opacity = "1";
  surface.after(trails);
  const ctx = trails.getContext("2d");
  const count = Math.min(8500, Math.ceil((w * h) / (intensive ? 230 : 410)));
  const particles = Array.from({ length: count }, () => ({ life: 0 }));
  let frame,
    previous = 0;
  function tick(now) {
    frame = requestAnimationFrame(tick);
    const elapsed = now - previous;
    if (elapsed < 30) return;
    previous = now;
    const dt = Math.min(55, elapsed) / 1000;
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = "rgba(0,0,0," + (1 - Math.exp(-dt * 5.2)) + ")";
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "source-over";
    ctx.beginPath();
    for (const p of particles) {
      if (p.life <= 0 || p.x < 0 || p.y < 0 || p.x >= w || p.y >= h) {
        p.x = Math.random() * w;
        p.y = Math.random() * h;
        p.life = 0.35 + Math.random() * 1.8;
      }
      p.life -= dt;
      const { u, south } = sample(p.x, p.y);
      const speed = Math.hypot(u, south);
      if (speed < 0.55) {
        p.life = 0;
        continue;
      }
      // Compress the visual speed range so fast winds stay continuous.
      const step = (dt * 165) / (speed + 28);
      ctx.moveTo(p.x, p.y);
      p.x += u * step;
      p.y += south * step;
      ctx.lineTo(p.x, p.y);
    }
    ctx.lineWidth = intensive ? 1.55 : 1.15;
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(255,255,255,.76)";
    ctx.stroke();
    update(trails);
  }
  frame = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(frame);
    trails.remove();
  };
}
