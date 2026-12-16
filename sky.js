"use strict";
// The galaxy behind everything. The spiral and star field are painted once,
// then only turned and twinkled, so it stays light on the graphics card.
const Sky = (() => {
  const TAU = Math.PI * 2;
  let canvas, ctx, w = 0, h = 0, scale = 1;
  let spiral, field, twinkles = [], shots = [];
  let turn = 0.6, last = 0, asleep = false, timer = 0;
  let mouse = { x: 0, y: 0 }, ease = { x: 0, y: 0 };
  let opts = {
    mode: "live", stars: 60, glow: 65, speed: 40, shooting: true, parallax: true, spot: [0.7, 0.4],
    colors: { deep: "#07040f", mid: "#170b33", arm: "#8d5cff", tip: "#e06bff", cool: "#6f8dff", core: "#fff0dc" },
  };
  const calm = matchMedia("(prefers-reduced-motion: reduce)");

  // Steady random numbers, so the sky looks the same each time it is painted.
  function dice(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const ink = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  function sheet(width, height) {
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    return [c, c.getContext("2d")];
  }
  function puff(g, x, y, r, color, alpha) {
    const glow = g.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, ink(color, alpha));
    glow.addColorStop(1, ink(color, 0));
    g.fillStyle = glow;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }

  function paintSpiral() {
    const size = 1300, R = size / 2;
    const rnd = dice(7);
    const bell = () => (rnd() + rnd() + rnd() + rnd() - 2) / 2;
    const c = Object.fromEntries(Object.entries(opts.colors).map(([k, v]) => [k, rgb(v)]));
    const [img, g] = sheet(size, size);
    g.globalCompositeOperation = "lighter";
    const glow = opts.glow / 65;
    const place = (spread) => {
      const far = Math.pow(rnd(), 0.72);
      const arm = rnd() < 0.82 ? Math.floor(rnd() * 2) : 0.5 + Math.floor(rnd() * 2);
      const a = arm * Math.PI + Math.log(far * 9 + 0.35) * 2.15 + bell() * spread * (1.15 - far * 0.55);
      return { far, x: R + Math.cos(a) * far * R * 0.94, y: R + Math.sin(a) * far * R * 0.94 };
    };
    for (let i = 0; i < 520; i++) {
      const p = place(0.9);
      const color = p.far < 0.3 ? mix(c.core, c.arm, p.far / 0.3) : mix(c.arm, rnd() < 0.5 ? c.tip : c.cool, (p.far - 0.3) / 0.7);
      puff(g, p.x, p.y, 26 + rnd() * 74, color, 0.052 * glow * (1.1 - p.far * 0.75) * Math.min(1, 0.16 + p.far * 2.6));
    }
    puff(g, R, R, R * 0.62, c.arm, 0.3 * glow);
    puff(g, R, R, R * 0.2, mix(c.core, c.tip, 0.45), 0.3 * glow);
    puff(g, R, R, R * 0.075, c.core, 0.6 * Math.min(1.1, glow));
    for (let i = 0; i < 15000; i++) {
      const p = place(1.15);
      const color = p.far < 0.28 ? mix(c.core, c.arm, p.far * 2) : mix([255, 255, 255], rnd() < 0.5 ? c.tip : c.cool, rnd() * 0.8);
      const s = rnd() < 0.015 ? 1.6 + rnd() * 1.4 : 0.4 + rnd() * 0.9;
      g.fillStyle = ink(color, (0.25 + rnd() * 0.6) * (1.1 - p.far * 0.8) * Math.min(1, 0.22 + p.far * 3));
      g.fillRect(p.x, p.y, s, s);
    }
    // Fade the rim so the disc never shows an edge.
    g.globalCompositeOperation = "destination-in";
    const rim = g.createRadialGradient(R, R, R * 0.5, R, R, R);
    rim.addColorStop(0, "#000");
    rim.addColorStop(1, "transparent");
    g.fillStyle = rim;
    g.fillRect(0, 0, size, size);
    spiral = img;
  }

  function paintField() {
    const rnd = dice(21);
    const c = Object.fromEntries(Object.entries(opts.colors).map(([k, v]) => [k, rgb(v)]));
    const [img, g] = sheet(Math.ceil((w + 60) * scale), Math.ceil((h + 60) * scale));
    g.scale(scale, scale);
    const back = g.createLinearGradient(0, 0, w * 0.35, h);
    back.addColorStop(0, opts.colors.mid);
    back.addColorStop(1, opts.colors.deep);
    g.fillStyle = back;
    g.fillRect(0, 0, w + 60, h + 60);
    g.globalCompositeOperation = "lighter";
    const haze = opts.glow / 65;
    const big = Math.max(w, h);
    puff(g, w * 0.08, h * 1.02, big * 0.5, c.arm, 0.17 * haze);
    puff(g, w * 0.98, h * 0.95, big * 0.42, c.cool, 0.12 * haze);
    puff(g, w * 0.42, -h * 0.1, big * 0.4, c.tip, 0.1 * haze);
    const count = Math.round(((w * h) / 900) * (opts.stars / 60));
    for (let i = 0; i < count; i++) {
      const size = rnd() < 0.05 ? 1.2 + rnd() * 0.9 : 0.3 + rnd() * 0.75;
      g.fillStyle = ink(mix([255, 255, 255], rnd() < 0.5 ? c.cool : c.tip, rnd() * 0.5), 0.2 + rnd() * 0.65);
      g.beginPath();
      g.arc(rnd() * (w + 60), rnd() * (h + 60), size, 0, TAU);
      g.fill();
    }
    field = img;
    twinkles = Array.from({ length: Math.round(opts.stars * 1.1) }, () => ({
      x: rnd() * w, y: rnd() * h, r: 0.7 + rnd() * 1.2, rate: 0.4 + rnd() * 1.4, at: rnd() * TAU,
      color: mix([255, 255, 255], rnd() < 0.5 ? c.cool : c.tip, 0.25),
    }));
  }

  function draw(now) {
    const dt = Math.min(0.1, (now - last) / 1000 || 0);
    last = now;
    const live = opts.mode === "live" && !calm.matches;
    if (live) turn += dt * opts.speed * 0.00075;
    ease.x += (mouse.x - ease.x) * 0.06;
    ease.y += (mouse.y - ease.y) * 0.06;
    const px = live && opts.parallax ? ease.x : 0, py = live && opts.parallax ? ease.y : 0;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.drawImage(field, -30 - px * 8, -30 - py * 8, w + 60, h + 60);
    if (opts.mode === "plain") return;
    ctx.globalCompositeOperation = "lighter";
    const size = Math.max(w * 0.95, h * 1.25);
    ctx.save();
    const [sx, sy] = w < 800 ? [0.7, 0.8] : opts.spot; // keeps the bright center off the text
    ctx.translate(w * sx - px * 18, h * sy - py * 18);
    ctx.rotate(-0.42);
    ctx.scale(1, 0.46);
    ctx.rotate(-turn);
    ctx.drawImage(spiral, -size / 2, -size / 2, size, size);
    ctx.restore();
    for (const s of twinkles) {
      const beat = live ? 0.5 + 0.5 * Math.sin(now / 1000 * s.rate + s.at) : 0.6;
      const x = s.x - px * 13, y = s.y - py * 13;
      ctx.fillStyle = ink(s.color, 0.25 + beat * 0.75);
      ctx.beginPath();
      ctx.arc(x, y, s.r * (0.7 + beat * 0.5), 0, TAU);
      ctx.fill();
    }
    if (!live) return;
    if (opts.shooting && Math.random() < dt / 9) {
      const a = 0.35 + Math.random() * 0.4;
      shots.push({ x: Math.random() * w * 0.8, y: Math.random() * h * 0.4, vx: Math.cos(a) * 900, vy: Math.sin(a) * 900, life: 0 });
    }
    shots = shots.filter((s) => (s.life += dt) < 0.8);
    for (const s of shots) {
      const x = s.x + s.vx * s.life, y = s.y + s.vy * s.life, fade = Math.sin((s.life / 0.8) * Math.PI);
      const tail = ctx.createLinearGradient(x, y, x - s.vx * 0.16, y - s.vy * 0.16);
      tail.addColorStop(0, `rgba(255,255,255,${0.9 * fade})`);
      tail.addColorStop(1, "rgba(255,255,255,0)");
      ctx.strokeStyle = tail;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - s.vx * 0.16, y - s.vy * 0.16);
      ctx.stroke();
    }
  }

  function loop(now) {
    timer = 0;
    if (!ctx || opts.mode === "picture") return;
    if (now - last > 30) draw(now); // about 30 frames a second is plenty
    if (opts.mode === "live" && !asleep && !document.hidden && !calm.matches) timer = requestAnimationFrame(loop);
  }
  function wake() {
    if (!timer) timer = requestAnimationFrame((t) => { last = 0; loop(t); });
  }
  function resize() {
    scale = Math.min(devicePixelRatio || 1, 2);
    w = innerWidth;
    h = innerHeight;
    canvas.width = w * scale;
    canvas.height = h * scale;
    paintField();
    wake();
  }
  return {
    start(el, more) {
      canvas = el;
      ctx = canvas.getContext("2d", { alpha: false });
      Object.assign(opts, more);
      paintSpiral();
      resize();
      let wait;
      addEventListener("resize", () => { clearTimeout(wait); wait = setTimeout(resize, 120); });
      addEventListener("pointermove", (e) => { mouse = { x: e.clientX / w - 0.5, y: e.clientY / h - 0.5 }; });
      document.addEventListener("visibilitychange", wake);
    },
    set(more) {
      const before = JSON.stringify(opts);
      opts = { ...opts, ...more };
      if (!ctx || before === JSON.stringify(opts)) return;
      canvas.hidden = opts.mode === "picture";
      paintSpiral();
      paintField();
      wake();
    },
    sleep(yes) {
      if (asleep === yes) return;
      asleep = yes;
      if (!yes) wake();
    },
  };
})();
