(() => {
  const canvas = document.getElementById('c');
  const ctx = canvas.getContext('2d');

  let W = 0, H = 0, DPR = 1;
  let shards = [];
  let pane = { x: 0, y: 0, w: 0, h: 0 };
  let cracks = null;
  let shake = 0;
  let mode = 'intact'; // intact | broken | air
  let airElapsed = 0;
  let resetTimer = 0;

  const rand = (a, b) => a + Math.random() * (b - a);

  /* ---------- 초기화 ---------- */

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    buildPane();
  }

  function buildPane() {
    const w = Math.min(W * 0.62, 820);
    const h = Math.min(H * 0.54, 520);
    pane = { x: (W - w) / 2, y: (H - h) / 2 - 16, w, h };
    buildShards();
    mode = 'intact';
    cracks = null;
    shake = 0;
    airElapsed = 0;
    resetTimer = 0;
  }

  function buildShards() {
    const cols = 14, rows = 9;
    const { x, y, w, h } = pane;
    const grid = [];

    for (let r = 0; r <= rows; r++) {
      const row = [];
      for (let c = 0; c <= cols; c++) {
        const edge = c === 0 || c === cols || r === 0 || r === rows;
        const jx = edge ? 0 : rand(-0.34, 0.34) * (w / cols);
        const jy = edge ? 0 : rand(-0.34, 0.34) * (h / rows);
        row.push({ x: x + (c / cols) * w + jx, y: y + (r / rows) * h + jy });
      }
      grid.push(row);
    }

    shards = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = grid[r][c];
        const b = grid[r][c + 1];
        const d = grid[r + 1][c];
        const e = grid[r + 1][c + 1];
        shards.push(makeShard(a, b, e));
        shards.push(makeShard(a, e, d));
      }
    }
  }

  function makeShard(a, b, c) {
    const cx = (a.x + b.x + c.x) / 3;
    const cy = (a.y + b.y + c.y) / 3;
    const local = [a, b, c].map(p => ({ x: p.x - cx, y: p.y - cy }));
    const area = Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2;

    return {
      cx, cy, local, area,
      x: cx, y: cy,
      vx: 0, vy: 0,
      rot: 0, vr: 0,
      alpha: 1,
      state: 'fixed',
      life: 0,
      seed: Math.random()
    };
  }

  /* ---------- 인터랙션 ---------- */

  function shatter(mx, my) {
    mode = 'broken';
    shake = 16;
    cracks = { x: mx, y: my, life: 1, ...createCracks(mx, my) };

    const reach = Math.max(pane.w, pane.h) * 0.85;

    for (const s of shards) {
      if (s.state !== 'fixed') continue;

      const dx = s.cx - mx;
      const dy = s.cy - my;
      const d = Math.hypot(dx, dy) || 1;
      const f = Math.max(0, 1 - d / reach);
      const nx = dx / d;
      const ny = dy / d;

      s.state = 'broken';
      s.vx = nx * (60 + 620 * f * f) + rand(-55, 55);
      s.vy = ny * (60 + 380 * f * f) - 160 * f + rand(-40, 40);
      s.vr = rand(-9, 9) * (0.3 + f);
      s.alpha = 1;
    }
  }

  function disperse() {
    if (mode === 'air') return;

    const cx = pane.x + pane.w / 2;
    const cy = pane.y + pane.h / 2;

    if (mode === 'intact') {
      cracks = { x: cx, y: cy, life: 1, ...createCracks(cx, cy) };
    }

    mode = 'air';
    airElapsed = 0;
    shake = 20;

    for (const s of shards) {
      const dx = s.x - cx;
      const dy = s.y - cy;
      const d = Math.hypot(dx, dy) || 1;

      s.state = 'air';
      s.life = 0;
      s.alpha = 1;
      s.vx = (dx / d) * rand(60, 340) + rand(-120, 120);
      s.vy = -rand(420, 860) + (dy / d) * 60;
      s.vr = rand(-11, 11);
    }
  }

  function createCracks(x, y) {
    const rays = [];
    const count = 11;

    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + rand(-0.12, 0.12);
      const len = rand(0.45, 1.15) * Math.max(pane.w, pane.h);
      const steps = 7;
      const pts = [{ x, y }];
      let px = x, py = y;

      for (let st = 1; st <= steps; st++) {
        const t = st / steps;
        const a = angle + rand(-0.18, 0.18) * (1 - t * 0.4);
        const seg = (len / steps) * rand(0.85, 1.15);
        px += Math.cos(a) * seg;
        py += Math.sin(a) * seg;
        pts.push({ x: px, y: py });
      }
      rays.push(pts);
    }

    const rings = [];
    for (let k = 0; k < 2; k++) {
      const base = 28 + k * 42;
      const segs = 22;
      const pts = [];
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const r = base + rand(-7, 7);
        pts.push({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r });
      }
      rings.push(pts);
    }

    return { rays, rings };
  }

  /* ---------- 업데이트 ---------- */

  function update(dt) {
    if (shake > 0) shake = Math.max(0, shake - dt * 46);

    if (cracks) {
      cracks.life -= dt * 1.5;
      if (cracks.life <= 0) cracks = null;
    }

    const floor = H - 24;

    for (const s of shards) {
      if (s.state === 'broken') {
        s.vy += 1500 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.rot += s.vr * dt;

        s.vx *= Math.pow(0.995, dt * 60);
        s.vr *= Math.pow(0.998, dt * 60);

        if (s.y > floor) {
          s.y = floor;
          s.vy *= -0.28;
          s.vx *= 0.7;
          s.vr *= 0.55;
          if (Math.abs(s.vy) < 60) {
            s.vy = 0;
            s.vr = 0;
          }
        }
      } else if (s.state === 'air') {
        s.life += dt;
        s.vy += 320 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.rot += s.vr * dt;

        s.vx *= Math.pow(0.985, dt * 60);
        s.vr *= Math.pow(0.995, dt * 60);

        if (s.life > 1.1) s.alpha = Math.max(0, s.alpha - dt * 0.45);
      }
    }

    if (mode === 'air') {
      airElapsed += dt;
      const alive = shards.some(s => s.alpha > 0.01);
      if (!alive && airElapsed > 1.5) {
        resetTimer += dt;
        if (resetTimer > 0.7) buildPane();
      }
    }
  }

  /* ---------- 렌더링 ---------- */

  function draw() {
    const bg = ctx.createRadialGradient(
      W / 2, H / 2, 0,
      W / 2, H / 2, Math.max(W, H) * 0.75
    );
    bg.addColorStop(0, '#0d1522');
    bg.addColorStop(1, '#04060a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    if (shake > 0.2) {
      ctx.translate(rand(-shake, shake) * 0.5, rand(-shake, shake) * 0.5);
    }

    if (mode === 'intact') drawPaneGlow();
    drawFixedShards();

    for (const s of shards) {
      if (s.state !== 'fixed') drawShard(s);
    }

    if (mode === 'intact') drawPaneOverlay();
    if (cracks) drawCracks();

    ctx.restore();
  }

  function drawPaneGlow() {
    ctx.save();
    ctx.shadowColor = 'rgba(120, 185, 255, 0.45)';
    ctx.shadowBlur = 60;
    ctx.fillStyle = 'rgba(100, 165, 235, 0.10)';
    ctx.fillRect(pane.x, pane.y, pane.w, pane.h);
    ctx.restore();
  }

  function drawFixedShards() {
    ctx.beginPath();
    for (const s of shards) {
      if (s.state !== 'fixed') continue;
      const p = s.local;
      ctx.moveTo(s.cx + p[0].x, s.cy + p[0].y);
      ctx.lineTo(s.cx + p[1].x, s.cy + p[1].y);
      ctx.lineTo(s.cx + p[2].x, s.cy + p[2].y);
      ctx.closePath();
    }

    const g = ctx.createLinearGradient(
      pane.x, pane.y,
      pane.x + pane.w, pane.y + pane.h
    );
    g.addColorStop(0.00, 'rgba(160, 205, 255, 0.16)');
    g.addColorStop(0.45, 'rgba(120, 170, 230, 0.06)');
    g.addColorStop(0.55, 'rgba(215, 240, 255, 0.13)');
    g.addColorStop(1.00, 'rgba(140, 190, 245, 0.09)');

    ctx.fillStyle = g;
    ctx.fill();
  }

  function drawPaneOverlay() {
    const { x, y, w, h } = pane;
    ctx.save();

    ctx.strokeStyle = 'rgba(205, 235, 255, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.shadowColor = 'rgba(140, 200, 255, 0.8)';
    ctx.shadowBlur = 18;
    ctx.strokeRect(x, y, w, h);
    ctx.shadowBlur = 0;

    const g = ctx.createLinearGradient(x, y + h, x + w, y);
    g.addColorStop(0.32, 'rgba(255, 255, 255, 0)');
    g.addColorStop(0.44, 'rgba(220, 245, 255, 0.16)');
    g.addColorStop(0.50, 'rgba(255, 255, 255, 0.28)');
    g.addColorStop(0.56, 'rgba(220, 245, 255, 0.12)');
    g.addColorStop(0.68, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 2, y + h * 0.35);
    ctx.lineTo(x + 2, y + 2);
    ctx.lineTo(x + w * 0.3, y + 2);
    ctx.stroke();

    ctx.restore();
  }

  function drawShard(s) {
    if (s.alpha <= 0.01) return;

    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.rot);
    ctx.globalAlpha = s.alpha;

    ctx.beginPath();
    ctx.moveTo(s.local[0].x, s.local[0].y);
    ctx.lineTo(s.local[1].x, s.local[1].y);
    ctx.lineTo(s.local[2].x, s.local[2].y);
    ctx.closePath();

    const bright = 0.10 + 0.10 * s.seed;
    ctx.fillStyle = `rgba(150, 200, 255, ${bright.toFixed(3)})`;
    ctx.fill();

    ctx.lineWidth = 0.9;
    ctx.strokeStyle = 'rgba(200, 234, 255, 0.75)';
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(s.local[0].x, s.local[0].y);
    ctx.lineTo(s.local[1].x, s.local[1].y);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    ctx.restore();
  }

  function drawCracks() {
    const a = Math.min(1, cracks.life);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(150, 210, 255, 0.9)';
    ctx.shadowBlur = 10;

    ctx.strokeStyle = 'rgba(225, 245, 255, 0.9)';
    ctx.lineWidth = 1.1;
    for (const ray of cracks.rays) {
      ctx.beginPath();
      ray.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(200, 230, 255, 0.5)';
    ctx.lineWidth = 0.9;
    for (const ring of cracks.rings) {
      ctx.beginPath();
      ring.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
    }

    const r = (1 - a) * 160 + 10;
    const flash = ctx.createRadialGradient(cracks.x, cracks.y, 0, cracks.x, cracks.y, r);
    flash.addColorStop(0, `rgba(235, 248, 255, ${0.5 * a})`);
    flash.addColorStop(1, 'rgba(180, 220, 255, 0)');
    ctx.fillStyle = flash;
    ctx.beginPath();
    ctx.arc(cracks.x, cracks.y, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  /* ---------- 이벤트 / 루프 ---------- */

  window.addEventListener('resize', resize);

  window.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;

    if (mode === 'intact') {
      shatter(e.clientX, e.clientY);
    } else {
      buildShards();
      mode = 'intact';
      shatter(e.clientX, e.clientY);
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Space') return;
    e.preventDefault();
    if (mode !== 'air') disperse();
  });

  let last = performance.now();
  function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.033);
    last = now;
    update(dt);
    draw();
    requestAnimationFrame(frame);
  }

  resize();
  requestAnimationFrame(frame);
})();
