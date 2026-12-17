(() => {
  const canvas = document.getElementById('c');
  const ctx = canvas.getContext('2d');

  let W = 0, H = 0, DPR = 1;
  let shards = [];
  let pane = { x: 0, y: 0, w: 0, h: 0 };
  let cracks = [];
  let shake = 0;
  let mode = 'intact'; // intact | cracked | air
  let airElapsed = 0;
  let resetTimer = 0;

  const TWO_PI = Math.PI * 2;
  const rand = (a, b) => a + Math.random() * (b - a);
  const triArea = (t) =>
    Math.abs((t[1].x - t[0].x) * (t[2].y - t[0].y) -
             (t[2].x - t[0].x) * (t[1].y - t[0].y)) / 2;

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
    cracks = [];
    shake = 0;
    airElapsed = 0;
    resetTimer = 0;
  }

  /* ---------- 파편 생성 (재귀 분할로 크기를 불규칙하게) ---------- */

  function buildShards() {
    const { x, y, w, h } = pane;
    const cols = 4, rows = 3;
    const grid = [];

    // 시작 격자: 테두리는 고정, 내부 정점만 살짝 흔든다
    for (let r = 0; r <= rows; r++) {
      const row = [];
      for (let c = 0; c <= cols; c++) {
        const edge = c === 0 || c === cols || r === 0 || r === rows;
        const jx = edge ? 0 : rand(-0.2, 0.2) * (w / cols);
        const jy = edge ? 0 : rand(-0.2, 0.2) * (h / rows);
        row.push({ x: x + (c / cols) * w + jx, y: y + (r / rows) * h + jy });
      }
      grid.push(row);
    }

    const target = (w * h) / 150; // 평균 파편 면적
    const minArea = target * 0.12;
    const stack = [];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = grid[r][c];
        const b = grid[r][c + 1];
        const d = grid[r + 1][c];
        const e = grid[r + 1][c + 1];
        stack.push({ pts: [a, b, e], depth: 0 });
        stack.push({ pts: [a, e, d], depth: 0 });
      }
    }

    // 큰 삼각형은 반드시, 작은 삼각형은 확률적으로 한 번 더 쪼갠다
    let guard = 0;
    while (stack.length && guard < 4000) {
      guard++;
      const { pts, depth } = stack.pop();
      const area = triArea(pts);

      let split = false;
      if (depth < 7 && area > minArea) {
        if (area > target * 2.2) split = true;
        else split = Math.random() < (area / (target * 3)) * rand(0.4, 1.6);
      }

      if (!split) {
        addShard(pts[0], pts[1], pts[2]);
        continue;
      }

      const [t1, t2] = splitTriangle(pts);
      stack.push({ pts: t1, depth: depth + 1 });
      stack.push({ pts: t2, depth: depth + 1 });
    }
  }

  function splitTriangle(t) {
    const edges = [[0, 1, 2], [1, 2, 0], [2, 0, 1]];
    const lens = edges.map(([i, j]) => Math.hypot(t[j].x - t[i].x, t[j].y - t[i].y));

    // 대부분 가장 긴 변을 쪼개고, 가끔 다른 변을 골라 모양을 흐트러뜨린다
    const ei = Math.random() < 0.7
      ? lens.indexOf(Math.max(...lens))
      : Math.floor(Math.random() * 3);
    const [i, j, k] = edges[ei];

    const mx = (t[i].x + t[j].x) / 2;
    const my = (t[i].y + t[j].y) / 2;
    const f = rand(-0.24, 0.24);
    const m = {
      x: mx + (t[j].x - t[i].x) * f,
      y: my + (t[j].y - t[i].y) * f
    };

    return [
      [t[i], m, t[k]],
      [m, t[j], t[k]]
    ];
  }

  function addShard(a, b, c) {
    const cx = (a.x + b.x + c.x) / 3;
    const cy = (a.y + b.y + c.y) / 3;
    const local = [a, b, c].map(p => ({ x: p.x - cx, y: p.y - cy }));

    shards.push({
      cx, cy, local,
      x: cx, y: cy,
      vx: 0, vy: 0,
      rot: 0, vr: 0,
      alpha: 1,
      state: 'fixed',
      life: 0,
      seed: Math.random()
    });
  }

  /* ---------- 인터랙션 ---------- */

  function addCrack(x, y) {
    mode = 'cracked';
    shake = Math.max(shake, 14);
    cracks.push(createCracks(x, y));
    if (cracks.length > 12) cracks.shift();
  }

  function createCracks(x, y) {
    const rayCount = Math.floor(rand(9, 14));
    const maxLen = Math.max(pane.w, pane.h) * rand(0.55, 0.95);
    const rays = [];

    for (let i = 0; i < rayCount; i++) {
      const baseAngle = (i / rayCount) * TWO_PI + rand(-0.14, 0.14);
      const len = maxLen * rand(0.45, 1.05);
      const steps = 9;
      const pts = [{ x, y }];
      let px = x, py = y;

      for (let st = 1; st <= steps; st++) {
        const t = st / steps;
        const a = baseAngle + rand(-0.17, 0.17) * (1 - t * 0.5);
        const seg = (len / steps) * rand(0.82, 1.18);
        px += Math.cos(a) * seg;
        py += Math.sin(a) * seg;
        pts.push({ x: px, y: py });
      }
      rays.push(pts);
    }

    // 균열끼리 이어지는 그물 모양 링
    const rings = [];
    for (const t of [0.3, 0.55, 0.8]) {
      const ring = [];
      for (const ray of rays) {
        const p = pointAlong(ray, t);
        ring.push({ x: p.x + rand(-2.5, 2.5), y: p.y + rand(-2.5, 2.5) });
      }
      rings.push(ring);
    }

    return { x, y, rays, rings, age: 0 };
  }

  function pointAlong(pts, t) {
    const total = pts.length - 1;
    const pos = t * total;
    const i = Math.min(total - 1, Math.floor(pos));
    const f = pos - i;
    return {
      x: pts[i].x + (pts[i + 1].x - pts[i].x) * f,
      y: pts[i].y + (pts[i + 1].y - pts[i].y) * f
    };
  }

  function disperse() {
    if (mode === 'air') return;

    const cx = pane.x + pane.w / 2;
    const cy = pane.y + pane.h / 2;

    mode = 'air';
    cracks = [];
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

  /* ---------- 업데이트 ---------- */

  function update(dt) {
    if (shake > 0) shake = Math.max(0, shake - dt * 46);

    for (const c of cracks) c.age += dt;

    const floor = H - 24;

    for (const s of shards) {
      if (s.state !== 'air') continue;

      s.life += dt;
      s.vy += 320 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.rot += s.vr * dt;

      s.vx *= Math.pow(0.985, dt * 60);
      s.vr *= Math.pow(0.995, dt * 60);

      if (s.life > 1.1) s.alpha = Math.max(0, s.alpha - dt * 0.45);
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

    if (mode !== 'air') drawPaneGlow();
    drawFixedShards();

    for (const s of shards) {
      if (s.state !== 'fixed') drawShard(s);
    }

    if (mode !== 'air') drawPaneOverlay();
    if (cracks.length) drawCracks();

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
    const { x, y, w, h } = pane;

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();

    for (const c of cracks) {
      const grow = Math.min(1, c.age * 6);
      const flashA = Math.max(0, 1 - c.age * 2.2);

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.shadowColor = 'rgba(170, 215, 255, 0.85)';
      ctx.shadowBlur = 8;

      const at = (p) => ({
        x: c.x + (p.x - c.x) * grow,
        y: c.y + (p.y - c.y) * grow
      });

      // 방사형 균열
      ctx.strokeStyle = `rgba(232, 246, 255, ${0.85 * grow})`;
      ctx.lineWidth = 1.15;
      for (const ray of c.rays) {
        ctx.beginPath();
        ray.forEach((p, i) => {
          const q = at(p);
          if (i) ctx.lineTo(q.x, q.y);
          else ctx.moveTo(q.x, q.y);
        });
        ctx.stroke();
      }

      // 균열을 잇는 그물 링
      ctx.strokeStyle = `rgba(205, 233, 255, ${0.42 * grow})`;
      ctx.lineWidth = 0.85;
      for (const ring of c.rings) {
        ctx.beginPath();
        ring.forEach((p, i) => {
          const q = at(p);
          if (i) ctx.lineTo(q.x, q.y);
          else ctx.moveTo(q.x, q.y);
        });
        ctx.closePath();
        ctx.stroke();
      }

      // 충격점 플래시 (짧게 사라짐)
      if (flashA > 0.01) {
        const r = (1 - flashA) * 150 + 12;
        const flash = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, r);
        flash.addColorStop(0, `rgba(235, 248, 255, ${0.5 * flashA})`);
        flash.addColorStop(1, 'rgba(180, 220, 255, 0)');
        ctx.fillStyle = flash;
        ctx.beginPath();
        ctx.arc(c.x, c.y, r, 0, TWO_PI);
        ctx.fill();
      }

      ctx.restore();
    }

    ctx.restore();
  }

  /* ---------- 이벤트 / 루프 ---------- */

  window.addEventListener('resize', resize);

  window.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;

    if (mode === 'air') buildPane();

    const { x, y, w, h } = pane;
    const inside = e.clientX >= x && e.clientX <= x + w &&
                   e.clientY >= y && e.clientY <= y + h;
    if (!inside) return;

    addCrack(e.clientX, e.clientY);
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
