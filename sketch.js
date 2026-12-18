(() => {
  const canvas = document.getElementById('c');
  const ctx = canvas.getContext('2d');

  let W = 0, H = 0, DPR = 1;
  let shards = [];
  let pane = { x: 0, y: 0, w: 0, h: 0 };
  let crackLines = [];
  let flashes = [];
  let confetti = [];
  let fireflies = [];
  let gather = null; // 0키: 흩뿌려진 반딧불이를 하나로 모으는 수렴점
  let gatherReady = false; // 0으로 수렴을 시작한 뒤 ↑ 불꽃놀이를 허용
  let upQueued = false; // 수렴 중 ↑를 누르면 모양 완성 후 다중 불꽃놀이 예약
  let lastShapeIndex = -1; // 0키 수렴 모양이 연속으로 겹치지 않게
  let lastTextIndex = -1; // '-'키 수렴 글씨가 연속으로 겹치지 않게
  let finaleQueue = []; // ↑로 예약된 무작위 다중 불꽃들
  let fireworks = []; // 수렴 후 터지는 불꽃놀이
  let stained = false; // false: 빈 유리, true: 스테인드글라스
  let mode = 'intact'; // intact | cracked | air
  let airElapsed = 0;
  let resetTimer = 0;

  const TWO_PI = Math.PI * 2;
  const rand = (a, b) => a + Math.random() * (b - a);

  /* ---------- 힘: Repeller(척력) / Attractor(인력) ---------- */

  // 스페이스바를 누르면 유리 중심이 척력점(repeller)이 되어 파편을 사방으로 밀어낸다
  const repeller = {
    x: 0, y: 0,
    strength: 760,
    radius: 0,
    power: 0,
    active: false,
    soft: false, // 스테인드글라스: 물에 풀리듯 완만한 퍼짐

    trigger(cx, cy, list) {
      this.x = cx;
      this.y = cy;
      this.radius = Math.max(W, H) * 1.5;
      this.power = 1;
      this.active = true;
      this.soft = stained;

      for (const s of list) {
        const dx = s.x - cx;
        const dy = s.y - cy;
        const d = Math.hypot(dx, dy);
        const base = d > 14 ? Math.atan2(dy, dx) : rand(0, TWO_PI);
        s.freeAng = base;

        if (this.soft) {
          // 수채화처럼 천천히 스며드는 흐름: 약한 초기 속도 + 작은 흔들림
          s.spread = rand(-0.3, 0.3);
          const ang = base + s.spread;
          const speed = rand(32, 112) * (0.8 + 0.4 * s.seed);
          s.vx = Math.cos(ang) * speed + rand(-12, 12);
          s.vy = Math.sin(ang) * speed + rand(-12, 12);
          s.vr = rand(-0.18, 0.18);
          continue;
        }

        s.spread = rand(-0.95, 0.95);

        // 척력점에서 밀려나는 방향 + 큰 각도 흔들림 → 중구난방
        const ang = base + s.spread;
        const speed = rand(240, 940) * (0.75 + 0.5 * s.seed);
        s.vx = Math.cos(ang) * speed + rand(-140, 140);
        s.vy = Math.sin(ang) * speed + rand(-140, 140);
      }
    },

    apply(s, dt) {
      const dx = s.x - this.x;
      const dy = s.y - this.y;
      const d = Math.hypot(dx, dy);
      const base = d > 14 ? Math.atan2(dy, dx) : s.freeAng;
      const ang = base + s.spread;
      const falloff = Math.max(0.25, 1 - d / this.radius);
      const acc = (this.soft ? 95 : this.strength) * this.power * falloff;

      s.vx += Math.cos(ang) * acc * dt;
      s.vy += Math.sin(ang) * acc * dt;
    },

    // ↑ 불꽃놀이: 폭발 중심에서 불꽃 입자를 바깥으로 밀어내는 척력 설정
    firework: {
      pull: 4.2,     // reach에 비례하는 가속도 계수 (1/s²)
      decay: 2.2,    // 시간에 따른 척력 세기 감소 (/s)
      radiusK: 1.18  // 영향을 미치는 반경 = reach * radiusK
    },

    // 불꽃 입자 하나에 척력(바깥 방향 + 입자별 흩어짐 각도 + 거리 감쇠)을 적용한다
    repelFirework(p, cx, cy, power, dt) {
      const cfg = this.firework;
      const dx = p.x - cx;
      const dy = p.y - cy;
      const d = Math.hypot(dx, dy);
      const base = d > 2 ? Math.atan2(dy, dx) : p.ang;
      const ang = base + p.spread;
      const falloff = Math.max(0.12, 1 - d / (p.reach * cfg.radiusK));
      const acc = p.reach * cfg.pull * p.boost * power * falloff;
      p.vx += Math.cos(ang) * acc * dt;
      p.vy += Math.sin(ang) * acc * dt;
    }
  };

  // 엔터를 누르면 각 파편의 제자리(원래 파편 중심)가 인력점(attractor)이 되어
  // 용수철 인력 + 감쇠로 유리판이 되도록 끌어당긴다
  const attractor = {
    stiffness: 78,
    damping: 16,
    rotStiffness: 34,
    rotDamping: 9.5,

    // 0키 반딧불이 수렴 설정: 중심 인력 + 나선형 소용돌이 + 감쇠
    firefly: {
      stiffness: 8.5,
      maxPull: 1900,
      damping: 0.915, // 60fps 기준 프레임 감쇠 계수
      swirl: 200,
      swirlRadius: 150
    },

    apply(s, dt) {
      // 위치 인력
      const ax = (s.cx - s.x) * this.stiffness - s.vx * this.damping;
      const ay = (s.cy - s.y) * this.stiffness - s.vy * this.damping;
      s.vx += ax * dt;
      s.vy += ay * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;

      // 회전도 0으로 끌어당김
      const angAcc = (0 - s.rot) * this.rotStiffness - s.vr * this.rotDamping;
      s.vr += angAcc * dt;
      s.rot += s.vr * dt;

      // 흩어지며 옅어진 투명도도 서서히 원래대로
      s.alpha += (1 - s.alpha) * Math.min(1, dt * 9);

      const dist = Math.hypot(s.cx - s.x, s.cy - s.y);
      const speed = Math.hypot(s.vx, s.vy);
      if (dist < 1.2 && speed < 14 && Math.abs(s.rot) < 0.03 && Math.abs(s.vr) < 0.3) {
        s.state = 'fixed';
        s.x = s.cx;
        s.y = s.cy;
        s.rot = 0;
        s.vx = 0;
        s.vy = 0;
        s.vr = 0;
        s.alpha = 1;
      }
    },

    // 반딧불이를 수렴점(tx, ty)으로 끌어당긴다. 가까울수록 소용돌이가 붙는다
    attractFirefly(f, tx, ty, dt) {
      const cfg = this.firefly;
      const dx = tx - f.x;
      const dy = ty - f.y;
      const d = Math.hypot(dx, dy) || 1;
      const pull = Math.min(cfg.maxPull, d * cfg.stiffness);
      const swirl = cfg.swirl * Math.min(1, d / cfg.swirlRadius);

      f.vx += ((dx / d) * pull + (-dy / d) * swirl) * dt;
      f.vy += ((dy / d) * pull + (dx / d) * swirl) * dt;

      const damp = Math.pow(cfg.damping, dt * 60);
      f.vx *= damp;
      f.vy *= damp;
      f.x += f.vx * dt;
      f.y += f.vy * dt;

      return d;
    }
  };

  /* ---------- 기하 도우미 ---------- */

  function signedArea(poly) {
    let a = 0;
    for (let i = 0, n = poly.length; i < n; i++) {
      const p = poly[i], q = poly[(i + 1) % n];
      a += p.x * q.y - q.x * p.y;
    }
    return a / 2;
  }

  const polyArea = (poly) => Math.abs(signedArea(poly));

  function ensureCCW(poly) {
    if (signedArea(poly) < 0) poly.reverse();
    return poly;
  }

  /* ---------- 스테인드글라스 팔레트 ---------- */

  const GLASS_PALETTE = [
    [234, 52, 86],     // 루비
    [246, 132, 42],    // 앰버
    [250, 206, 70],    // 골드
    [58, 202, 128],    // 에메랄드
    [48, 152, 236],    // 코발트
    [88, 102, 236],    // 사파이어
    [166, 92, 232],    // 자수정
    [234, 88, 176],    // 로즈
    [44, 196, 190]     // 틸
  ];
  const PALE_GLASS = [210, 230, 248];

  function pickGlassColor(x, y) {
    if (Math.random() < 0.05) return PALE_GLASS.slice();

    const nx = (x - pane.x) / pane.w;
    const ny = (y - pane.y) / pane.h;

    // 대각선으로 색이 흐르고, 파편마다 살짝 흔들려 팔레트가 자연스럽게 섞인다
    let t = (nx * 0.75 + ny * 0.45 + rand(-0.09, 0.09)) % 1;
    if (t < 0) t += 1;

    const n = GLASS_PALETTE.length;
    const f = t * n;
    const a = GLASS_PALETTE[Math.floor(f) % n];
    const b = GLASS_PALETTE[(Math.floor(f) + 1) % n];
    const k = (f - Math.floor(f)) * 0.35;

    return [
      Math.round(a[0] + (b[0] - a[0]) * k),
      Math.round(a[1] + (b[1] - a[1]) * k),
      Math.round(a[2] + (b[2] - a[2]) * k)
    ];
  }

  function glassColorFor(x, y) {
    const base = pickGlassColor(x, y);
    const bright = 0.82 + Math.random() * 0.3;
    return base.map(v => Math.min(255, Math.round(v * bright)));
  }

  function recolorShards() {
    for (const s of shards) s.color = glassColorFor(s.cx, s.cy);
  }

  function centroidOf(poly) {
    let x = 0, y = 0;
    for (const p of poly) { x += p.x; y += p.y; }
    return { x: x / poly.length, y: y / poly.length };
  }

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
    crackLines = [];
    flashes = [];
    confetti = [];
    airElapsed = 0;
    resetTimer = 0;
    fireflies = [];
    gather = null;
    gatherReady = false;
    upQueued = false;
    finaleQueue = [];
    fireworks = [];
    repeller.active = false;
    repeller.power = 0;
    repeller.soft = false;
  }

  function panePoly() {
    const { x, y, w, h } = pane;
    return [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
  }

  /* ---------- 금 가기 전 기본 파편: 아주 큰 조각 + 아주 작은 조각 ---------- */

  function buildShards() {
    shards = [];
    const { w, h } = pane;
    const paneArea = w * h;
    const minArea = paneArea / 600; // 이보다 작아지면 더 쪼개지 않음
    const MAX_LEAVES = 420;

    const p = panePoly();
    const stack = [
      { pts: [p[0], p[1], p[2]], depth: 0 },
      { pts: [p[0], p[2], p[3]], depth: 0 }
    ];

    let guard = 0;
    while (stack.length && guard < 6000) {
      guard++;
      const { pts, depth } = stack.pop();
      const area = polyArea(pts);
      const leaves = shards.length + stack.length;

      // 가지마다 확률적으로 일찍 멈춰 큰 파편을 남기고,
      // 다른 가지는 잘게 쪼개져 아주 작은 파편을 만든다
      const stopChance = depth === 1 ? 0.22 : 0.16;
      const stop = depth >= 1 && (
        area <= minArea ||
        depth >= 9 ||
        leaves >= MAX_LEAVES ||
        Math.random() < stopChance
      );

      if (stop) {
        shards.push(makeShard(pts));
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

    // 대부분 가장 긴 변을 쪼개고, 가끔 다른 변을 고른다
    const ei = Math.random() < 0.7
      ? lens.indexOf(Math.max(...lens))
      : Math.floor(Math.random() * 3);
    const [i, j, k] = edges[ei];

    // 가끔 끝쪽에 가깝게 잘라 뾰족한 조각을 만든다
    let f;
    if (Math.random() < 0.3) f = (Math.random() < 0.5 ? -1 : 1) * rand(0.24, 0.38);
    else f = rand(-0.2, 0.2);

    const m = {
      x: (t[i].x + t[j].x) / 2 + (t[j].x - t[i].x) * f,
      y: (t[i].y + t[j].y) / 2 + (t[j].y - t[i].y) * f
    };

    return [
      [t[i], m, t[k]],
      [m, t[j], t[k]]
    ];
  }

  function makeShard(polyIn) {
    const poly = ensureCCW(polyIn.slice());
    const c = centroidOf(poly);
    const local = poly.map(p => ({ x: p.x - c.x, y: p.y - c.y }));

    // 가장 긴 변 → 하이라이트 선
    let hiA = local[0], hiB = local[1], best = -1;
    for (let i = 0; i < local.length; i++) {
      const a = local[i], b = local[(i + 1) % local.length];
      const d = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
      if (d > best) { best = d; hiA = a; hiB = b; }
    }

    // 파편마다 스테인드글라스 색을 입힌다 (밝기도 조금씩 다르게)
    const color = glassColorFor(c.x, c.y);

    return {
      poly, cx: c.x, cy: c.y, local,
      hi: [hiA, hiB],
      color,
      x: c.x, y: c.y,
      vx: 0, vy: 0,
      rot: 0, vr: 0,
      alpha: 1,
      state: 'fixed',
      life: 0,
      seed: Math.random()
    };
  }

  /* ---------- 클릭: 선을 그어 파편을 실제로 쪼갠다 (금 = 파편 경계) ---------- */

  function splitPolyByLine(poly, px, py, dx, dy) {
    const n = poly.length;
    // 직선의 한쪽 방향을 +, 반대쪽을 -로 두는 부호 있는 거리
    const d = poly.map(p => (p.x - px) * dy - (p.y - py) * dx);

    let hasPos = false, hasNeg = false;
    for (const v of d) {
      if (v > 1e-7) hasPos = true;
      else if (v < -1e-7) hasNeg = true;
    }
    if (!hasPos || !hasNeg) return [poly];

    const pos = [], neg = [];
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n];
      const da = d[i], db = d[(i + 1) % n];

      if (da >= -1e-7) pos.push(a);
      if (da <= 1e-7) neg.push(a);

      if ((da > 1e-7 && db < -1e-7) || (da < -1e-7 && db > 1e-7)) {
        const t = da / (da - db);
        const ip = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        pos.push(ip);
        neg.push(ip);
      }
    }

    const minPart = 0.5;
    const P = pos.length >= 3 && polyArea(pos) > minPart ? ensureCCW(pos) : null;
    const N = neg.length >= 3 && polyArea(neg) > minPart ? ensureCCW(neg) : null;

    if (P && N) return [P, N];
    return [poly];
  }

  function clipLineToPane(px, py, dx, dy) {
    const { x, y, w, h } = pane;
    let t0 = -Infinity, t1 = Infinity;

    const slab = (p, d, lo, hi) => {
      if (Math.abs(d) < 1e-9) return p >= lo && p <= hi;
      let a = (lo - p) / d;
      let b = (hi - p) / d;
      if (a > b) { const tmp = a; a = b; b = tmp; }
      t0 = Math.max(t0, a);
      t1 = Math.min(t1, b);
      return t0 <= t1;
    };

    if (!slab(px, dx, x, x + w)) return null;
    if (!slab(py, dy, y, y + h)) return null;
    if (t0 > t1) return null;

    return {
      ax: px + dx * t0, ay: py + dy * t0,
      bx: px + dx * t1, by: py + dy * t1
    };
  }

  function addCrackLine(px, py, dx, dy, cx, cy) {
    const seg = clipLineToPane(px, py, dx, dy);
    if (!seg) return;

    // 클릭 지점에서 가까운 선 위의 점을 성장 시작점으로
    const len2 = (seg.bx - seg.ax) ** 2 + (seg.by - seg.ay) ** 2 || 1;
    const ts = Math.max(0, Math.min(1,
      ((cx - seg.ax) * (seg.bx - seg.ax) + (cy - seg.ay) * (seg.by - seg.ay)) / len2
    ));

    crackLines.push({
      ax: seg.ax, ay: seg.ay, bx: seg.bx, by: seg.by,
      sx: seg.ax + (seg.bx - seg.ax) * ts,
      sy: seg.ay + (seg.by - seg.ay) * ts,
      age: 0
    });
  }

  function addCracksAt(cx, cy) {
    // 처음 클릭이면 숨겨둔 기본 파편을 버리고, 금 가는 선으로만 파편을 만든다
    if (mode !== 'cracked') {
      shards = [makeShard(panePoly())];
    }

    mode = 'cracked';
    flashes.push({ x: cx, y: cy, age: 0 });

    // 과도하게 조각이 많아지면 렌더링 보호를 위해 여기서 멈춤
    if (shards.length > 2600 || crackLines.length > 160) return;

    const lines = [];
    const span = Math.min(pane.w, pane.h);

    // 충격점을 지나는 방사형 균열 (4~6개의 직선 = 8~12갈래)
    const radial = Math.floor(rand(4, 7));
    const base = rand(0, Math.PI);
    for (let i = 0; i < radial; i++) {
      const ang = base + (i / radial) * Math.PI + rand(-0.38, 0.38) * (Math.PI / radial);
      lines.push({ x: cx, y: cy, ang });
    }

    // 충격점 주변을 가로지르는 링 형태의 균열 (2~4개)
    const rings = Math.floor(rand(2, 5));
    for (let i = 0; i < rings; i++) {
      const theta = rand(0, TWO_PI);
      const r = rand(22, span * 0.36);
      const px = cx + Math.cos(theta) * r;
      const py = cy + Math.sin(theta) * r;
      const ang = theta + Math.PI / 2 + rand(-0.65, 0.65);
      lines.push({ x: px, y: py, ang });
    }

    for (const ln of lines) {
      const dx = Math.cos(ln.ang);
      const dy = Math.sin(ln.ang);

      const next = [];
      for (const s of shards) {
        const parts = splitPolyByLine(s.poly, ln.x, ln.y, dx, dy);
        if (parts.length === 1) next.push(s);
        else for (const p of parts) next.push(makeShard(p));
      }
      shards = next;

      addCrackLine(ln.x, ln.y, dx, dy, cx, cy);
    }
  }

  /* ---------- 스페이스바: 금 간 그대로(파편 모양 그대로) 공중으로 ---------- */

  function disperse() {
    if (mode === 'air') return;

    const cx = pane.x + pane.w / 2;
    const cy = pane.y + pane.h / 2;

    mode = 'air';
    flashes = [];
    airElapsed = 0;
    resetTimer = 0;

    fireflies = [];
    gather = null;
    gatherReady = false;
    upQueued = false;
    finaleQueue = [];
    fireworks = [];
    for (const s of shards) {
      s.state = 'air';
      s.life = 0;
      s.alpha = 1;
      s.emitFirefly = false;
      s.fireflyBorn = false;
    }

    // 스테인드글라스: 녹아내린 물감에서 반딧불이가 태어나 날아간다
    if (stained) markFireflyEmitters();

    // 중심의 척력점(repeller)이 모든 파편을 사방으로 밀어낸다
    repeller.trigger(cx, cy, shards);

    // 유리와 함께 흩날리는 컨페티
    spawnConfetti(cx, cy);
  }

  /* ---------- 컨페티 ---------- */

  const CONFETTI_COLORS = GLASS_PALETTE.concat([
    [255, 255, 255],
    [255, 126, 198],
    [255, 236, 170]
  ]);

  function spawnConfetti(cx, cy) {
    const count = 160;
    const { x: px, y: py, w: pw, h: ph } = pane;

    for (let i = 0; i < count; i++) {
      const x = px + Math.random() * pw;
      const y = py + Math.random() * ph;
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.hypot(dx, dy);
      const base = d > 12 ? Math.atan2(dy, dx) : rand(0, TWO_PI);
      const ang = base + rand(-0.75, 0.75);
      const speed = rand(280, 980) * (0.75 + Math.random() * 0.5);
      const color = CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)];
      const round = Math.random() < 0.25;

      confetti.push({
        x, y,
        vx: Math.cos(ang) * speed + rand(-110, 110),
        vy: Math.sin(ang) * speed + rand(-110, 110),
        w: rand(5, 11),
        h: round ? rand(3, 5.5) : rand(2.5, 5),
        rot: rand(0, TWO_PI),
        vr: rand(-14, 14),
        color,
        shape: round ? 'circle' : 'rect',
        age: 0,
        life: rand(1.5, 2.4),
        phase: rand(0, TWO_PI),
        flutter: rand(4, 8),
        sway: rand(40, 130)
      });
    }
  }

  function updateConfetti(dt) {
    for (let i = confetti.length - 1; i >= 0; i--) {
      const c = confetti[i];
      c.age += dt;
      if (c.age >= c.life) {
        confetti.splice(i, 1);
        continue;
      }

      c.vy += 320 * dt;
      c.vx *= Math.pow(0.972, dt * 60);
      c.vy *= Math.pow(0.988, dt * 60);

      // 나풀거리는 좌우 흔들림 + 뒤집히는 회전
      const fl = Math.sin(c.age * c.flutter + c.phase);
      c.x += (c.vx + fl * c.sway) * dt;
      c.y += c.vy * dt;
      c.rot += c.vr * dt + Math.cos(c.age * c.flutter + c.phase) * dt * 3;
    }
  }

  function drawConfetti() {
    for (const c of confetti) {
      const fade = Math.min(1, (c.life - c.age) / 0.5);
      if (fade <= 0.01) continue;

      const tw = 0.25 + 0.75 * Math.abs(Math.cos(c.age * c.flutter + c.phase));
      const [r, g, b] = c.color;

      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.globalAlpha = fade * 0.92;

      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.88)`;
      ctx.strokeStyle = `rgba(${Math.min(255, r + 70)}, ${Math.min(255, g + 70)}, ${Math.min(255, b + 70)}, 0.9)`;
      ctx.lineWidth = 0.7;

      ctx.beginPath();
      if (c.shape === 'circle') {
        ctx.ellipse(0, 0, Math.max(0.6, c.h * tw), c.h, 0, 0, TWO_PI);
      } else {
        const w = Math.max(0.8, c.w * tw);
        ctx.rect(-w / 2, -c.h / 2, w, c.h);
      }
      ctx.fill();
      ctx.stroke();

      ctx.restore();
    }
  }

  /* ---------- 반딧불이: 녹아내린 파편에서 태어나 날아간다 ---------- */

  function markFireflyEmitters() {
    const n = shards.length;
    if (!n) return;
    const count = Math.min(120, n);
    const idxs = shards.map((_, i) => i);
    for (let k = 0; k < count; k++) {
      const j = k + Math.floor(Math.random() * (n - k));
      const tmp = idxs[k]; idxs[k] = idxs[j]; idxs[j] = tmp;
      shards[idxs[k]].emitFirefly = true;
    }
  }

  function spawnFireflyFrom(s) {
    const [r, g, b] = s.color;
    // 물감 색을 거의 유지한 채 살짝만 따뜻하게 (파편 색에 맞춘 반딧불이)
    const warm = 0.2;
    const cr = Math.min(255, Math.round((r * (1 - warm) + 255 * warm) * 1.06));
    const cg = Math.min(255, Math.round((g * (1 - warm) + 226 * warm) * 1.06));
    const cb = Math.min(255, Math.round((b * (1 - warm) + 138 * warm) * 1.06));

    const baseAng = Math.atan2(s.vy, s.vx) + rand(-0.7, 0.7);
    const speed = rand(24, 68);
    const formDur = rand(0.55, 0.85);
    const flight = rand(2.0, 2.9);

    fireflies.push({
      src: s,
      x: s.x,
      y: s.y,
      vx: 0, vy: 0,
      tvx: Math.cos(baseAng) * speed + rand(-8, 8),
      tvy: Math.sin(baseAng) * speed - rand(8, 26),
      launched: false,
      color: [cr, cg, cb],
      age: 0,
      formDur,
      life: formDur + flight,
      size: rand(1.5, 2.9),
      seed: rand(0, TWO_PI),
      flicker: rand(5, 9),
      wob: rand(1.2, 2.2)
    });
  }

  function updateFireflies(dt) {
    for (let i = fireflies.length - 1; i >= 0; i--) {
      const f = fireflies[i];
      f.age += dt;

      // 0키로 모양 만들기: 각 반딧불이가 랜덤 모양의 제자리(슬롯)로 attractor의 인력으로 빨려든다
      if (gather) {
        if (f.formed) {
          // 모양이 완성된 뒤: 제자리에서 잔잔히 떠는 상태 유지
          const bobX = Math.sin(f.age * 2.4 + f.seed) * 1.7;
          const bobY = Math.cos(f.age * 2.0 + f.seed * 1.3) * 1.7;
          f.x += (f.slotX + bobX - f.x) * Math.min(1, dt * 9);
          f.y += (f.slotY + bobY - f.y) * Math.min(1, dt * 9);
          f.vx = Math.cos(f.age * 2.4 + f.seed) * 4.1;
          f.vy = -Math.sin(f.age * 2.0 + f.seed * 1.3) * 3.4;
          continue;
        }

        if (f.slotX === undefined) assignGatherSlot(f);
        const d = attractor.attractFirefly(f, f.slotX, f.slotY, dt);
        if (d < 13) {
          f.formed = true;
          gather.absorbed++;
          gather.colors.push(f.color);
        }
        continue;
      }

      if (f.age >= f.life) {
        fireflies.splice(i, 1);
        continue;
      }

      if (f.age < f.formDur) {
        // 물감 덩어리 안에서 빛이 서서히 응축되는 단계: 아직 덩어리 곁에 머문다
        const src = f.src;
        const pull = Math.min(1, dt * 7);
        const wobX = Math.sin(f.age * 5.2 + f.seed) * 3.5;
        const wobY = Math.cos(f.age * 4.6 + f.seed * 1.3) * 3.5;
        f.x += (src.x + wobX - f.x) * pull;
        f.y += (src.y + wobY - f.y) * pull;
        continue;
      }

      if (!f.launched) {
        f.launched = true;
        f.vx = f.tvx;
        f.vy = f.tvy;
      }

      // 나풀거리며 살짝 위로 떠오르는 비행
      f.vx += Math.sin(f.age * f.wob * 2.3 + f.seed) * 46 * dt;
      f.vy += Math.cos(f.age * f.wob * 1.9 + f.seed * 1.7) * 36 * dt - 11 * dt;
      const damp = Math.pow(0.99, dt * 60);
      f.vx *= damp;
      f.vy *= damp;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
    }
  }

  function drawFireflies() {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // 글씨 수렴: 반딧불이가 앉을 글자 윤곽을 은은한 금빛으로 함께 밝힌다
    if (gather && gather.text && gather.textLayout) {
      const lay = gather.textLayout;
      const progress = gather.phase === 'formed'
        ? 1
        : Math.min(1, gather.absorbed / Math.max(1, gather.points.length));
      const fadeIn = Math.min(1, gather.t / 0.45);
      const lit = gather.phase === 'formed' ? 1 : 0.35 + 0.65 * progress;
      ctx.save();
      ctx.font = lay.font;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.shadowColor = `rgba(255, 206, 122, ${(0.8 * lit * fadeIn).toFixed(3)})`;
      ctx.shadowBlur = lay.fontPx * 0.32;
      const grad = ctx.createLinearGradient(0, gather.y - lay.fontPx, 0, gather.y + lay.fontPx);
      grad.addColorStop(0, `rgba(255, 249, 228, ${(0.16 * lit * fadeIn).toFixed(3)})`);
      grad.addColorStop(1, `rgba(255, 214, 142, ${(0.16 * lit * fadeIn).toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.strokeStyle = `rgba(255, 241, 204, ${(0.34 * lit * fadeIn).toFixed(3)})`;
      ctx.lineWidth = Math.max(1, lay.fontPx * 0.02);
      for (const line of lay.lines) {
        const y = gather.y + line.dy;
        ctx.fillText(line.text, gather.x, y);
        ctx.strokeText(line.text, gather.x, y);
      }
      ctx.restore();
    }

    // 모양이 만들어지는 동안에만: 수렴점의 빛이 점점 옅어지며 사라진다 (완성된 모양을 가리지 않게)
    if (gather && gather.phase === 'forming') {
      const progress = Math.min(1, gather.absorbed / Math.max(1, gather.points.length));
      const pulse = 0.72 + 0.28 * Math.sin(gather.t * 15);
      const vis = pulse * (1 - progress * 0.82);
      const R = 24 + 48 * (1 - progress) + 8 * pulse;

      let cr = 255, cg = 224, cb = 150;
      if (gather.colors.length) {
        let sr = 0, sg = 0, sb = 0;
        for (const c of gather.colors) { sr += c[0]; sg += c[1]; sb += c[2]; }
        const n = gather.colors.length;
        cr = Math.min(255, Math.round(sr / n)); cg = Math.min(255, Math.round(sg / n)); cb = Math.min(255, Math.round(sb / n));
      }

      const gg = ctx.createRadialGradient(gather.x, gather.y, 0, gather.x, gather.y, R);
      gg.addColorStop(0, `rgba(255, 252, 238, ${(0.62 * vis).toFixed(3)})`);
      gg.addColorStop(0.22, `rgba(${cr}, ${cg}, ${cb}, ${(0.42 * vis).toFixed(3)})`);
      gg.addColorStop(0.55, `rgba(${cr}, ${cg}, ${cb}, ${(0.13 * vis).toFixed(3)})`);
      gg.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, 0)`);
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.arc(gather.x, gather.y, R, 0, TWO_PI);
      ctx.fill();
    }

    for (const f of fireflies) {
      const form = Math.min(1, f.age / f.formDur);
      const fe = smoothstep(form); // 0: 물감 번짐, 1: 응축된 빛
      const t = f.age / f.life;
      const outEnv = gather ? 1 : (t < 0.68 ? 1 : Math.max(0, 1 - (t - 0.68) / 0.32));
      const twinkle = 0.55 + 0.45 * Math.sin(f.age * f.flicker + f.seed);
      if (outEnv <= 0.01) continue;

      const [r, g, b] = f.color;
      const sp = Math.hypot(f.vx, f.vy) || 1;
      const tx = f.vx / sp, ty = f.vy / sp;
      const textGather = !!(gather && gather.text);

      // 꼬리: 완전히 날아오른 뒤부터 남는 잔광
      const tailAmt = gather
        ? (gather.phase === 'formed' ? 0.5 : 1)
        : Math.max(0, Math.min(1, (f.age - f.formDur * 0.65) / 0.45));
      if (tailAmt > 0.01) {
        const tailK = textGather ? 0.32 : 1;
        for (let k = 4; k >= 1; k--) {
          const d = k * (5 + sp * 0.055) * tailAmt * tailK;
          const px = f.x - tx * d + Math.sin(f.age * 6 + f.seed + k) * 1.6;
          const py = f.y - ty * d + Math.cos(f.age * 5 + f.seed * 1.3 + k) * 1.6;
          ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(outEnv * tailAmt * twinkle * 0.2 * (1 - k / 5)).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(px, py, f.size * (1 - k * 0.14), 0, TWO_PI);
          ctx.fill();
        }
      }

      // 물감 번짐(넓고 흐릿함) → 반딧불이 후광(작고 밝음)으로 서서히 응축
      // 글씨 수렴 때는 후광을 작게 유지해 점 하나하나가 글자 획을 이루도록 한다
      const R = textGather
        ? f.size * (4.3 - 1.5 * fe + 0.7 * twinkle * fe)
        : f.size * (10 - 5.2 * fe + 2.5 * twinkle * fe);
      const glowA = outEnv * (0.32 + 0.68 * fe) * (form < 1 ? 0.55 + 0.45 * twinkle : twinkle);
      const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, R);
      grad.addColorStop(0, `rgba(255, 250, 226, ${(0.95 * glowA * fe).toFixed(3)})`);
      grad.addColorStop(0.16 + 0.08 * (1 - fe), `rgba(${r}, ${g}, ${b}, ${(glowA * (0.72 - 0.18 * fe)).toFixed(3)})`);
      grad.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, ${(glowA * 0.22).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(f.x, f.y, R, 0, TWO_PI);
      ctx.fill();

      // 밝은 심지 (형성되면서 점점 또렷해짐)
      if (fe > 0.04) {
        ctx.fillStyle = `rgba(255, 252, 232, ${(0.92 * outEnv * fe * twinkle).toFixed(3)})`;
        ctx.beginPath();
        const coreR = textGather ? 0.56 + 0.5 * fe : 0.25 + 0.4 * fe;
        ctx.arc(f.x, f.y, f.size * coreR, 0, TWO_PI);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  /* ---------- 0키: 반딧불이를 랜덤 모양으로 모아 불꽃놀이로 터뜨린다 ---------- */

  function startGather(kind = 'shape') {
    // 흩뿌려져 있는 상태(air)에서만, 그리고 스테인드글라스 반딧불이가 있을 때만
    if (mode !== 'air' || !stained || gather) return;

    let pending = 0;
    for (const s of shards) {
      if (s.state === 'air' && s.emitFirefly && !s.fireflyBorn && s.alpha > 0.01) pending++;
    }
    if (!fireflies.length && !pending) return;

    const cx = pane.x + pane.w / 2;
    const cy = pane.y + pane.h * 0.47;
    const expected = Math.max(1, fireflies.length + pending);

    let shapeName;
    let chosenText = null;
    let textLayout = null;
    let points;
    if (kind === 'text') {
      // '-': 문구 셋 중 하나를 무작위로 고른다 (바로 전에 나온 문구는 피한다)
      let idx;
      do {
        idx = Math.floor(Math.random() * GATHER_TEXTS.length);
      } while (GATHER_TEXTS.length > 1 && idx === lastTextIndex);
      lastTextIndex = idx;
      chosenText = GATHER_TEXTS[idx];
      shapeName = 'text';
      const built = buildGatherText(expected, chosenText, cx, cy);
      points = built.points;
      textLayout = built.layout;
    } else {
      const shape = buildGatherShape(expected, cx, cy);
      shapeName = shape.name;
      points = shape.points;
    }

    gather = {
      x: cx,
      y: cy,
      t: 0,
      hold: 0, // 모양이 완성된 뒤 머무는 시간
      phase: 'forming', // forming → formed(모양 유지) → 터짐
      absorbed: 0,
      colors: [],
      nextSlot: 0,
      shape: shapeName,
      text: chosenText,
      textLayout,
      points
    };
    gatherReady = true; // 이제 ↑로 무작위 다중 불꽃놀이를 터뜨릴 수 있다
    upQueued = false;
  }

  function assignGatherSlot(f) {
    if (!gather || !gather.points.length) return;
    const p = gather.points[gather.nextSlot % gather.points.length];
    gather.nextSlot++;
    f.slotX = p.x;
    f.slotY = p.y;
  }

  function burstGather(withFinale) {
    if (!gather) return;
    const g = gather;
    const colors = fireflies.length
      ? fireflies.map(f => f.color)
      : g.colors.slice();
    gather = null;
    fireflies = [];
    burstFirework({ x: g.x, y: g.y, colors }, { colors });
    if (withFinale) launchFinale();
  }

  function updateGather(dt) {
    if (!gather) return;
    gather.t += dt;

    let pending = 0;
    for (const s of shards) {
      if (s.state === 'air' && s.emitFirefly && !s.fireflyBorn && s.alpha > 0.01) pending++;
    }

    if (gather.phase === 'forming') {
      if (gather.absorbed === 0 && fireflies.length === 0 && !pending) {
        gather = null; // 모을 반딧불이가 없으면 해제
        upQueued = false;
        return;
      }

      const allFormed = fireflies.length > 0 && pending === 0 &&
        fireflies.every(f => f.formed);
      if (allFormed || (gather.t > 6 && fireflies.length > 0)) {
        gather.phase = 'formed';
        gather.hold = 0;
        if (upQueued) {
          upQueued = false;
          burstGather(true); // 수렴 중 예약된 ↑: 모양이 완성되자마자 중심 불꽃 + 다중 불꽃놀이
        }
      } else if (gather.t > 6) {
        gather = null;
        upQueued = false;
      }
      return;
    }

    // formed: 완성된 모양을 잠시 감상한 뒤 중심 불꽃으로 터뜨린다
    gather.hold += dt;
    if (gather.hold > 2.6) {
      const q = upQueued;
      upQueued = false;
      burstGather(q);
    }
  }

  function burstFirework(g, opts = {}) {
    const srcColors = opts.colors ||
      (g.colors.length ? g.colors : [[255, 214, 120]]);
    const count = opts.count || 132;
    const particles = [];
    const reach = opts.reach || Math.max(220, Math.min(W, H) * 0.32);
    let maxLife = 0;

    for (let i = 0; i < count; i++) {
      const c = srcColors[Math.floor(Math.random() * srcColors.length)];
      const whiten = Math.random() < 0.3 ? rand(0.45, 0.8) : rand(0, 0.18);
      const r = Math.min(255, Math.round(c[0] + (255 - c[0]) * whiten));
      const gg = Math.min(255, Math.round(c[1] + (250 - c[1]) * whiten));
      const b = Math.min(255, Math.round(c[2] + (232 - c[2]) * whiten));

      // 불꽃의 퍼짐은 repeller의 척력이 만든다: 중심에서 작은 초기 속도로 출발해
      // repelFirework()가 바깥으로 밀어주고, power가 줄면 자연스럽게 감속한다
      const ang = rand(0, TWO_PI);
      const tier = Math.random();
      let boost, spread, size, life, drag, grav, twinkle, streak;

      if (tier < 0.56) {
        // 천천히 길게 뻗는 주 불꽃: 완만하게 감속하며 궤적이 또렷하게 보인다
        boost = rand(0.82, 1.18);
        spread = rand(-0.2, 0.2);
        size = rand(1.3, 2.7);
        life = rand(1.9, 2.8);
        drag = 0.986;
        grav = 36;
        twinkle = Math.random() < 0.3 ? rand(11, 20) : 0;
        streak = true;
      } else if (tier < 0.86) {
        // 안쪽에서 천천히 흩어지며 오래 깜빡이는 잔불
        boost = rand(0.32, 0.62);
        spread = rand(-0.42, 0.42);
        size = rand(1.0, 2.2);
        life = rand(2.0, 2.9);
        drag = 0.988;
        grav = 24;
        twinkle = Math.random() < 0.55 ? rand(8, 16) : 0;
        streak = false;
      } else {
        // 중심에서 아주 천천히 떠오르는 큰 불씨
        boost = rand(0.1, 0.28);
        spread = rand(-0.65, 0.65);
        size = rand(2.1, 3.8);
        life = rand(2.2, 3.0);
        drag = 0.99;
        grav = 15;
        twinkle = rand(5, 10);
        streak = false;
      }
      if (life > maxLife) maxLife = life;

      const nudge = rand(0.02, 0.08) * reach * boost;
      particles.push({
        x: g.x, y: g.y,
        vx: Math.cos(ang) * nudge,
        vy: Math.sin(ang) * nudge,
        ang,
        spread,
        reach,
        boost,
        color: [r, gg, b],
        age: 0,
        life,
        size,
        drag,
        grav,
        twinkle,
        streak,
        seed: rand(0, TWO_PI)
      });
    }

    fireworks.push({
      x: g.x, y: g.y,
      age: 0,
      life: maxLife + 0.12,
      power: 1, // repeller 척력 세기 (시간에 따라 감소)
      flashR: reach * 1.5,
      ringR: reach * 1.08,
      ring2R: reach * 0.72,
      colors: srcColors,
      particles
    });
  }

  /* ---------- ↑키: 0으로 모은 뒤 무작위 위치·다양한 색의 다중 불꽃놀이 ---------- */

  function hslToRgb(h, s, l) {
    h = (((h % 360) + 360) % 360) / 360;
    s /= 100;
    l /= 100;
    if (s === 0) {
      const v = Math.round(l * 255);
      return [v, v, v];
    }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const channel = (t) => {
      t = ((t % 1) + 1) % 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    return [
      Math.round(channel(h + 1 / 3) * 255),
      Math.round(channel(h) * 255),
      Math.round(channel(h - 1 / 3) * 255)
    ];
  }

  function randomBurstColors() {
    // 불꽃마다 색상환에서 무작위 기준색을 잡고 2~3가지 색으로 퍼뜨린다
    const n = 2 + Math.floor(Math.random() * 2);
    const base = Math.random() * 360;
    const colors = [];
    for (let i = 0; i < n; i++) {
      const hue = base + i * rand(80, 170) + (i ? rand(-18, 18) : 0);
      colors.push(hslToRgb(hue, rand(78, 100), rand(54, 64)));
    }
    return colors;
  }

  /* ---------- 0키: 반딧불이가 만들어지는 랜덤 모양들 ---------- */

  function pointInPoly(x, y, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1];
      const xj = poly[j][0], yj = poly[j][1];
      if ((yi > y) !== (yj > y) &&
          x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
        inside = !inside;
      }
    }
    return inside;
  }

  function rotatePoints(pts, ang) {
    const c = Math.cos(ang), s = Math.sin(ang);
    for (const p of pts) {
      const x = p.x * c - p.y * s;
      const y = p.x * s + p.y * c;
      p.x = x;
      p.y = y;
    }
    return pts;
  }

  // 닫힌 다각형 둘레를 따라 n개를 균등 배치 (모양 윤곽선용)
  function resampleOutline(poly, n, jitter = 0) {
    const m = poly.length;
    const segLen = new Array(m);
    let total = 0;
    for (let i = 0; i < m; i++) {
      const a = poly[i], b = poly[(i + 1) % m];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      segLen[i] = l;
      total += l;
    }

    const pts = [];
    for (let k = 0; k < n; k++) {
      let target = ((k + 0.5) / n) * total;
      let i = 0;
      while (i < m - 1 && target > segLen[i]) {
        target -= segLen[i];
        i++;
      }
      const a = poly[i], b = poly[(i + 1) % m];
      const t = segLen[i] > 0 ? Math.min(1, target / segLen[i]) : 0;
      const x = a[0] + (b[0] - a[0]) * t + (jitter ? rand(-jitter, jitter) : 0);
      const y = a[1] + (b[1] - a[1]) * t + (jitter ? rand(-jitter, jitter) : 0);
      pts.push({ x, y });
    }
    return pts;
  }

  // 다각형 내부를 균등하게 채우는 점들 (불꽃 실루엣용)
  function fillPolygon(poly, n) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of poly) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1];
      if (p[1] > maxY) maxY = p[1];
    }
    const pts = [];
    let guard = 0;
    while (pts.length < n && guard < n * 500) {
      guard++;
      const x = rand(minX, maxX);
      const y = rand(minY, maxY);
      if (pointInPoly(x, y, poly)) pts.push({ x, y });
    }
    while (pts.length < n) pts.push({ x: 0, y: 0 });
    return pts;
  }

  function shapeGalaxy(n) {
    // 소용돌이 은하수: 2~3개의 나선팔 + 밝은 중심핵
    const arms = 2 + Math.floor(Math.random() * 2);
    const tilt = rand(-0.6, 0.6);
    const squash = rand(0.5, 0.72);
    const spin = Math.random() < 0.5 ? 1 : -1;
    const coreN = Math.max(2, Math.round(n * 0.1));
    const armN = n - coreN;
    const perArm = new Array(arms).fill(0);
    for (let i = 0; i < armN; i++) perArm[i % arms]++;

    const pts = [];
    for (let i = 0; i < coreN; i++) {
      const a = rand(0, TWO_PI);
      const r = Math.sqrt(Math.random()) * 0.16;
      pts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
    }
    for (let a = 0; a < arms; a++) {
      const cnt = perArm[a];
      for (let k = 0; k < cnt; k++) {
        const t = cnt > 1 ? k / (cnt - 1) : 0;
        const rr = 0.1 + 0.92 * Math.pow(t, 0.85) + rand(-0.022, 0.022);
        const ang = a * (TWO_PI / arms) + spin * t * Math.PI * 2.25 + rand(-0.07, 0.07);
        pts.push({ x: Math.cos(ang) * rr * 1.06, y: Math.sin(ang) * rr * squash });
      }
    }
    return rotatePoints(pts, tilt);
  }

  function shapeStar(n) {
    // 다섯 꼭짓점 별 윤곽선
    const spikes = 5;
    const inner = rand(0.4, 0.46);
    const rot = -Math.PI / 2 + rand(-0.25, 0.25);
    const poly = [];
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? 1 : inner;
      const a = rot + (i / (spikes * 2)) * TWO_PI;
      poly.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    return resampleOutline(poly, n, 0.022);
  }

  function shapeMoon(n) {
    // 초승달: 큰 원 안이면서 오른쪽으로 치우친 작은 원 밖인 영역
    const ix = rand(0.34, 0.42);
    const iy = rand(-0.14, -0.03);
    const ir = rand(0.78, 0.84);
    const tilt = rand(-0.55, 0.55);
    const pts = [];
    let guard = 0;
    while (pts.length < n && guard < n * 600) {
      guard++;
      const x = rand(-1, 1);
      const y = rand(-1, 1);
      if (x * x + y * y > 1) continue;
      const dx = x - ix, dy = y - iy;
      if (dx * dx + dy * dy < ir * ir) continue;
      pts.push({ x, y });
    }
    while (pts.length < n) pts.push({ x: -0.6, y: 0 });
    return rotatePoints(pts, tilt);
  }

  function shapeSmiley(n) {
    // 웃는 얼굴: 얼굴 테두리 + 두 눈 + 웃는 입
    const faceN = Math.round(n * 0.54);
    const eyeN = Math.max(1, Math.round(n * 0.075));
    const smileN = Math.max(2, n - faceN - eyeN * 2);
    const pts = [];

    for (let i = 0; i < faceN; i++) {
      const a = (i / faceN) * TWO_PI + rand(-0.025, 0.025);
      const r = 0.96 + rand(-0.018, 0.018);
      pts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
    }
    for (const ex of [-0.34, 0.34]) {
      for (let i = 0; i < eyeN; i++) {
        const a = rand(0, TWO_PI);
        const r = Math.sqrt(Math.random()) * 0.09;
        pts.push({ x: ex + Math.cos(a) * r, y: -0.27 + Math.sin(a) * r });
      }
    }
    for (let i = 0; i < smileN; i++) {
      const t = smileN > 1 ? i / (smileN - 1) : 0.5;
      const a = Math.PI * (0.16 + 0.68 * t);
      pts.push({
        x: Math.cos(a) * 0.62 + rand(-0.012, 0.012),
        y: -0.03 + Math.sin(a) * 0.58 + rand(-0.012, 0.012)
      });
    }
    return rotatePoints(pts, rand(-0.22, 0.22));
  }

  function shapeFlame(n) {
    // 위로 뾰족한 불꽃 실루엣
    const tip = rand(-0.14, 0.14);
    const wave = rand(-0.05, 0.05);
    const poly = [
      [tip, -1.08],
      [0.2 + tip * 0.5, -0.66],
      [0.42 + wave, -0.4],
      [0.58 + wave, -0.1],
      [0.58, 0.24],
      [0.47, 0.55],
      [0.28, 0.81],
      [0, 0.97],
      [-0.28, 0.81],
      [-0.47, 0.55],
      [-0.58, 0.24],
      [-0.58 - wave, -0.1],
      [-0.42 - wave, -0.4],
      [-0.2 + tip * 0.5, -0.66]
    ];
    return rotatePoints(fillPolygon(poly, n), rand(-0.2, 0.2));
  }

  function shapeHeart(n) {
    // 하트 곡선 윤곽선
    const dense = [];
    for (let i = 0; i < 240; i++) {
      const t = (i / 240) * TWO_PI;
      const x = 16 * Math.pow(Math.sin(t), 3);
      const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
      dense.push([x / 17, y / 17]);
    }
    return rotatePoints(resampleOutline(dense, n, 0.02), rand(-0.32, 0.32));
  }

  function shapePuzzle(n) {
    // 퍼즐 조각: 위·오른쪽은 튀어나온 꼭지, 아래·왼쪽은 들어간 홈
    const D = 0.72;
    const neck = rand(0.1, 0.13);   // 꼭지 원 중심이 변에서 떨어진 거리
    const knobR = rand(0.19, 0.23);  // 꼭지 반지름
    const corners = [
      [-D, -D], [D, -D], [D, D], [-D, D]
    ];
    // 각 변의 바깥쪽 법선과 꼭지(튀어나옴)/홈(들어감) 여부
    const sides = [
      { out: [0, -1], knob: true },   // 위: 바깥으로 튀어나온 꼭지
      { out: [1, 0], knob: true },    // 오른쪽: 바깥 꼭지
      { out: [0, 1], knob: false },   // 아래: 안쪽으로 들어간 홈
      { out: [-1, 0], knob: false }   // 왼쪽: 안쪽 홈
    ];
    const mod = (x) => ((x % TWO_PI) + TWO_PI) % TWO_PI;
    const dense = [];

    for (let s = 0; s < 4; s++) {
      const A = corners[s], B = corners[(s + 1) % 4];
      const tx = B[0] - A[0], ty = B[1] - A[1];
      const len = Math.hypot(tx, ty);
      const T = [tx / len, ty / len];
      const dir = sides[s].knob ? 1 : -1;
      const nx = sides[s].out[0] * dir, ny = sides[s].out[1] * dir;
      const M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
      const C = [M[0] + nx * neck, M[1] + ny * neck];
      const half = Math.sqrt(knobR * knobR - neck * neck);
      const P1 = [M[0] - T[0] * half, M[1] - T[1] * half];
      const P2 = [M[0] + T[0] * half, M[1] + T[1] * half];

      // 변을 따라 꼭지/홈 시작점까지
      const seg = 10;
      for (let k = 0; k < seg; k++) {
        const t = k / seg;
        dense.push([A[0] + (P1[0] - A[0]) * t, A[1] + (P1[1] - A[1]) * t]);
      }

      // 원호: P1 → 바깥 꼭대기 → P2 를 지나는 쪽으로 돈다
      const a1 = Math.atan2(P1[1] - C[1], P1[0] - C[0]);
      const a2 = Math.atan2(P2[1] - C[1], P2[0] - C[0]);
      const ap = Math.atan2(ny, nx);
      const diff = mod(a2 - a1);
      const sweep = mod(ap - a1) <= diff ? diff : -(TWO_PI - diff);
      const arcSeg = 26;
      for (let k = 0; k < arcSeg; k++) {
        const a = a1 + sweep * (k / arcSeg);
        dense.push([C[0] + Math.cos(a) * knobR, C[1] + Math.sin(a) * knobR]);
      }
    }

    // 조각 무게중심을 원점 근처로 맞추고 살짝 기울인다
    for (const p of dense) { p[0] -= 0.15; p[1] += 0.15; }
    return rotatePoints(resampleOutline(dense, n, 0.016), rand(-0.42, 0.42));
  }

  const SHAPES = [
    { name: 'galaxy', build: shapeGalaxy },
    { name: 'star', build: shapeStar },
    { name: 'moon', build: shapeMoon },
    { name: 'smiley', build: shapeSmiley },
    { name: 'flame', build: shapeFlame },
    { name: 'heart', build: shapeHeart },
    { name: 'puzzle', build: shapePuzzle }
  ];

  function buildGatherShape(n, cx, cy) {
    let idx;
    do {
      idx = Math.floor(Math.random() * SHAPES.length);
    } while (SHAPES.length > 1 && idx === lastShapeIndex);
    lastShapeIndex = idx;

    const R = Math.max(92, Math.min(W, H) * 0.205);
    const pts = SHAPES[idx].build(n);
    for (const p of pts) {
      p.x = cx + p.x * R;
      p.y = cy + p.y * R;
    }
    return { name: SHAPES[idx].name, points: pts };
  }

  /* ---------- '-'키: 반딧불이가 만들어내는 글씨 문구 ---------- */

  const GATHER_TEXTS = [
    '2027 HAPPY NEW YEAR!',
    '2학기 종강!',
    '교수님 감사합니다!'
  ];

  // 긴 문구는 가운데 공백에서 두 줄로 나눠 반딧불이 점 밀도를 높인다
  function splitGatherText(text) {
    if (text.length <= 9) return [text];
    let cut = -1;
    let bestDist = Infinity;
    for (let i = 0; i < text.length; i++) {
      if (text[i] !== ' ') continue;
      const dist = Math.abs(i - text.length / 2);
      if (dist < bestDist) { bestDist = dist; cut = i; }
    }
    if (cut < 0) return [text];
    return [text.slice(0, cut), text.slice(cut + 1)];
  }

  // 글씨를 실제로 그려 잉크 픽셀을 뽑은 뒤, n개 점이 글자 전체에 고르게 퍼지도록 배치한다
  function buildGatherText(n, text, cx, cy) {
    const lines = splitGatherText(text);
    const maxW = Math.max(120, pane.w * 0.88);
    const maxH = Math.max(90, pane.h * 0.46);
    const fontFamily = '"Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", "Helvetica Neue", Arial, sans-serif';
    const weight = 700;

    const off = document.createElement('canvas');
    const octx = off.getContext('2d', { willReadFrequently: true });

    // 기준 크기에서 문구 비율을 잰 뒤, 판 안에 꽉 차게 확대/축소한다
    const BASE = 100;
    const LINE = BASE * 1.2;
    const GAP = BASE * 0.08;
    const refH = lines.length * LINE + (lines.length - 1) * GAP;
    octx.font = `${weight} ${BASE}px ${fontFamily}`;
    let refW = 1;
    for (const line of lines) refW = Math.max(refW, octx.measureText(line).width);

    const scale = Math.min(maxW / refW, maxH / refH);
    const fontPx = BASE * scale;
    const pad = 16;
    off.width = Math.ceil(refW * scale) + pad * 2;
    off.height = Math.ceil(refH * scale) + pad * 2;
    octx.clearRect(0, 0, off.width, off.height);
    const font = `${weight} ${fontPx}px ${fontFamily}`;
    octx.font = font;
    octx.textAlign = 'center';
    octx.textBaseline = 'middle';
    octx.fillStyle = '#fff';
    const textLines = lines.map((line, i) => ({
      text: line,
      dy: pad + (i + 0.5) * LINE * scale + i * GAP * scale - off.height / 2
    }));
    for (const line of textLines) octx.fillText(line.text, off.width / 2, off.height / 2 + line.dy);

    const { width: bw, height: bh } = off;
    const layout = { font, fontPx, lines: textLines };
    const data = octx.getImageData(0, 0, bw, bh).data;

    // 후보 잉크 픽셀 수집 (해상도에 맞춰 촘촘히, 너무 많으면 성기게)
    let step = Math.max(1, Math.round(Math.min(bw, bh) / 150));
    let ink = [];
    const collect = (s) => {
      ink = [];
      for (let y = 0; y < bh; y += s) {
        for (let x = 0; x < bw; x += s) {
          if (data[(y * bw + x) * 4 + 3] > 110) ink.push([x, y]);
        }
      }
    };
    collect(step);
    if (ink.length < n) { step = 1; collect(1); }

    let chosen = [];
    if (!ink.length) {
      // 안전장치: 글씨를 전혀 그릴 수 없는 환경이면 원형으로라도 모은다
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TWO_PI;
        chosen.push([Math.cos(a), Math.sin(a)]);
      }
      const R = Math.max(92, Math.min(W, H) * 0.205);
      return {
        points: chosen.map(([ux, uy]) => ({
          x: cx + ux * R,
          y: cy + uy * R
        })),
        layout: null
      };
    }

    // 최원점 샘플링: 이미 고른 점들에서 가장 먼 잉크 픽셀을 차례로 선택 → 글자 전체에 고른 밀도
    let firstIdx = Math.floor(Math.random() * ink.length);
    const minD = new Float64Array(ink.length);
    for (let i = 0; i < ink.length; i++) {
      const dx = ink[i][0] - ink[firstIdx][0];
      const dy = ink[i][1] - ink[firstIdx][1];
      minD[i] = dx * dx + dy * dy;
    }
    chosen = [ink[firstIdx]];
    let guard = 0;
    while (chosen.length < n && guard < n) {
      guard++;
      let far = -1;
      let farD = -1;
      for (let i = 0; i < ink.length; i++) {
        if (minD[i] > farD) { farD = minD[i]; far = i; }
      }
      if (far < 0) break;
      const p = ink[far];
      chosen.push(p);
      minD[far] = -1;
      for (let i = 0; i < ink.length; i++) {
        if (minD[i] < 0) continue;
        const dx = ink[i][0] - p[0];
        const dy = ink[i][1] - p[1];
        const d = dx * dx + dy * dy;
        if (d < minD[i]) minD[i] = d;
      }
    }
    while (chosen.length < n) chosen.push(ink[Math.floor(Math.random() * ink.length)]);

    // 글씨 블록의 중심을 수렴점에 맞춘다 (아래 그려지는 글자 윤곽과 같은 좌표계)
    return {
      points: chosen.map(([x, y]) => ({
        x: cx + x - bw / 2 + rand(-1.4, 1.4),
        y: cy + y - bh / 2 + rand(-1.4, 1.4)
      })),
      layout
    };
  }

  function queueFinale() {
    // 0으로 반딧불이를 모은 상태에서만 ↑가 동작한다
    if (mode !== 'air' || !stained || !gatherReady) return;

    gatherReady = false;
    if (gather) {
      if (gather.phase === 'formed') {
        // 모양이 완성된 상태에서 ↑: 모양을 중심으로 불꽃이 터지며 다중 불꽃놀이 시작
        burstGather(true);
        return;
      }
      // 아직 모으는 중이면 모양이 완성되는 즉시 터지도록 예약
      upQueued = true;
      return;
    }
    launchFinale();
  }

  function launchFinale() {
    const baseReach = Math.max(220, Math.min(W, H) * 0.32);
    const total = 5 + Math.floor(Math.random() * 2); // 5~6발
    let delay = 0.55; // 먼저 중심 불꽃이 퍼지는 모습을 볼 시간

    for (let i = 0; i < total; i++) {
      const scale = rand(0.6, 0.95);
      finaleQueue.push({
        x: rand(W * 0.16, W * 0.84),
        y: rand(H * 0.15, H * 0.68),
        delay,
        scale,
        reach: baseReach * scale,
        colors: randomBurstColors()
      });
      delay += rand(0.34, 0.62);
    }
  }

  function updateFinaleQueue(dt) {
    if (!finaleQueue.length) return;

    for (let i = 0; i < finaleQueue.length; i++) {
      const b = finaleQueue[i];
      b.delay -= dt;
      if (b.delay > 0) continue;

      finaleQueue.splice(i, 1);
      i--;
      burstFirework({ x: b.x, y: b.y, colors: [] }, {
        colors: b.colors,
        count: Math.round(72 + 38 * b.scale),
        reach: b.reach
      });
    }
  }

  function updateFireworks(dt) {
    const decay = repeller.firework.decay;
    for (let i = fireworks.length - 1; i >= 0; i--) {
      const fw = fireworks[i];
      fw.age += dt;
      if (fw.age >= fw.life) {
        fireworks.splice(i, 1);
        continue;
      }
      fw.power = Math.max(0, fw.power - dt * decay);

      for (const p of fw.particles) {
        if (p.age >= p.life) continue;
        p.age += dt;
        // 불꽃의 바깥 방향 가속은 repeller의 척력이 담당한다
        repeller.repelFirework(p, fw.x, fw.y, fw.power, dt);

        const drag = Math.pow(p.drag, dt * 60);
        p.vx *= drag;
        p.vy *= drag;
        p.vy += p.grav * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
    }
  }

  function drawFireworks() {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';

    for (const fw of fireworks) {
      const a = fw.age;

      // 1) 터지는 순간의 은은하게 오래 남는 섬광
      if (a < 0.75) {
        const k = a / 0.75;
        const R = fw.flashR * (0.25 + 0.75 * (1 - Math.pow(1 - k, 2)));
        const fa = Math.pow(1 - k, 2.0);
        const fg = ctx.createRadialGradient(fw.x, fw.y, 0, fw.x, fw.y, R);
        fg.addColorStop(0, `rgba(255, 251, 236, ${(0.82 * fa).toFixed(3)})`);
        fg.addColorStop(0.22, `rgba(255, 230, 160, ${(0.5 * fa).toFixed(3)})`);
        fg.addColorStop(0.55, `rgba(255, 184, 96, ${(0.15 * fa).toFixed(3)})`);
        fg.addColorStop(1, 'rgba(255, 170, 80, 0)');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(fw.x, fw.y, R, 0, TWO_PI);
        ctx.fill();
      }

      // 2) 천천히 퍼져나가는 충격파 링 2겹
      if (a < 1.6) {
        const k = Math.min(1, a / 1.6);
        const r = 8 + fw.ringR * (1 - Math.pow(1 - k, 2.0));
        const ra = Math.pow(1 - k, 1.35);
        ctx.strokeStyle = `rgba(255, 238, 196, ${(0.46 * ra).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.5, 2.8 * (1 - k));
        ctx.beginPath();
        ctx.arc(fw.x, fw.y, r, 0, TWO_PI);
        ctx.stroke();

        const k2 = Math.min(1, a / 1.15);
        const r2 = 6 + fw.ring2R * (1 - Math.pow(1 - k2, 1.9));
        ctx.strokeStyle = `rgba(255, 214, 150, ${(0.26 * Math.pow(1 - k2, 1.5)).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.4, 1.8 * (1 - k2));
        ctx.beginPath();
        ctx.arc(fw.x, fw.y, r2, 0, TWO_PI);
        ctx.stroke();
      }

      // 3) 불꽃 파티클: 길어진 궤적 + 깜빡이는 불씨
      for (const p of fw.particles) {
        if (p.age >= p.life) continue;
        const t = p.age / p.life;
        const env = Math.pow(1 - t, 1.2);
        const tw = p.twinkle
          ? 0.4 + 0.6 * Math.pow(Math.abs(Math.sin(p.age * p.twinkle + p.seed)), 1.4)
          : 1;
        const al = env * tw;
        if (al <= 0.02) continue;

        const [r, g, b] = p.color;
        const sp = Math.hypot(p.vx, p.vy);

        if (p.streak) {
          // 주 불꽃의 부드러운 발광점
          ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(al * 0.28).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 2.4, 0, TWO_PI);
          ctx.fill();

          if (sp > 8) {
            const tl = Math.min(0.085, 34 / sp);
            ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${(al * 0.78).toFixed(3)})`;
            ctx.lineWidth = p.size * (0.55 + 0.45 * env);
            ctx.beginPath();
            ctx.moveTo(p.x - p.vx * tl, p.y - p.vy * tl);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
          }
        } else if (al > 0.06) {
          // 가느다란 잔불 후광
          ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(al * 0.24).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 2.3, 0, TWO_PI);
          ctx.fill();
        }

        ctx.fillStyle = `rgba(255, 250, 232, ${(al * 0.9).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.32 + 0.48 * env), 0, TWO_PI);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  /* ---------- 엔터: 흩어진 파편을 제자리로 모아 다시 한 장의 유리판으로 ---------- */

  function startReassemble() {
    if (mode !== 'air' && mode !== 'return') return;

    mode = 'return';
    resetTimer = 0;
    fireflies = [];
    gather = null;
    gatherReady = false;
    upQueued = false;
    finaleQueue = [];
    fireworks = [];

    const cx = pane.x + pane.w / 2;
    const cy = pane.y + pane.h / 2;
    const diag = Math.max(pane.w, pane.h) || 1;

    for (const s of shards) {
      s.state = 'return';
      s.fromAlpha = Math.max(s.alpha, 0.25);
      s.alpha = s.fromAlpha;
      s.t = 0;
      s.delay = rand(0, 0.08) + Math.min(0.18, (Math.hypot(s.cx - cx, s.cy - cy) / diag) * 0.2);
    }
  }

  /* ---------- 업데이트 ---------- */

  function update(dt) {
    for (const cl of crackLines) cl.age += dt;
    for (const f of flashes) f.age += dt;
    flashes = flashes.filter(f => f.age < 0.6);

    if (repeller.active) {
      repeller.power = Math.max(0, repeller.power - dt * 1.2);
      if (repeller.power <= 0) repeller.active = false;
    }

    updateConfetti(dt);
    updateGather(dt);
    updateFireflies(dt);
    updateFinaleQueue(dt);
    updateFireworks(dt);

    for (const s of shards) {
      if (s.state === 'air') {
        s.life += dt;

        if (stained) {
          // 수채화처럼 물속에서 서서히 번지며 떠다니는 움직임
          s.vy += 6 * dt; // 거의 중력 없이
          const wave = Math.sin(s.y * 0.011 + s.seed * 9 + s.life * 1.3);
          const swirl = Math.cos(s.x * 0.009 - s.seed * 7 + s.life * 1.05);
          s.vx += wave * 24 * dt;
          s.vy += swirl * 20 * dt;

          if (repeller.active) repeller.apply(s, dt);
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          s.rot += s.vr * dt;

          s.vx *= Math.pow(0.988, dt * 60);
          s.vr *= Math.pow(0.994, dt * 60);

          // 형태가 풀려 물감처럼 번지며 천천히 옅어지다, 반딧불이로 이어지며 빠르게 사라짐
          if (s.life > 1.9) {
            const fadeRate = s.life > 2.2 ? 0.95 : 0.34;
            s.alpha = Math.max(0, s.alpha - dt * fadeRate);
          }
          // 물감이 충분히 풀린 뒤부터 자기 색의 반딧불이가 서서히 응축된다
          if (s.emitFirefly && !s.fireflyBorn && s.life >= 2.1) {
            s.fireflyBorn = true;
            spawnFireflyFrom(s);
          }
        } else {
          s.vy += 170 * dt;
          if (repeller.active) repeller.apply(s, dt);
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          s.rot += s.vr * dt;

          s.vx *= Math.pow(0.985, dt * 60);
          s.vr *= Math.pow(0.995, dt * 60);

          // 흩뿌려진 파편이 너무 오래 떠 있지 않도록 조금 더 빨리 사라지게
          if (s.life > 0.9) s.alpha = Math.max(0, s.alpha - dt * 0.65);
        }
      } else if (s.state === 'return') {
        s.t += dt;
        if (s.t >= s.delay) attractor.apply(s, dt);
      }
    }

    if (mode === 'return') {
      const stillMoving = shards.some(s => s.state === 'return');
      if (!stillMoving) {
        // 다시 합쳐진 유리에 금이 남아 있었다면 그 금을 다시 그린다
        for (const cl of crackLines) cl.age = 0;
        mode = crackLines.length ? 'cracked' : 'intact';
      }
    }

    if (mode === 'air') {
      airElapsed += dt;
      const alive = shards.some(s => s.alpha > 0.01) ||
        fireflies.length > 0 || gather !== null || finaleQueue.length > 0 ||
        fireworks.length > 0;
      if (!alive && airElapsed > 1.2) {
        resetTimer += dt;
        if (resetTimer > 0.45) buildPane();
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

    const paneVisible = mode === 'intact' || mode === 'cracked';
    if (paneVisible) drawPaneGlow();
    drawFixedShards();

    for (const s of shards) {
      if (s.state !== 'fixed') drawShard(s);
    }

    if (fireflies.length || gather) drawFireflies();
    if (fireworks.length) drawFireworks();

    if (paneVisible) {
      drawPaneOverlay();
      if (crackLines.length || flashes.length) drawCracks();
    }

    if (confetti.length) drawConfetti();

    ctx.restore();
  }

  function drawPaneGlow() {
    ctx.save();
    if (stained) {
      ctx.shadowColor = 'rgba(255, 205, 160, 0.4)';
      ctx.shadowBlur = 64;
      ctx.fillStyle = 'rgba(255, 222, 188, 0.09)';
    } else {
      ctx.shadowColor = 'rgba(120, 185, 255, 0.45)';
      ctx.shadowBlur = 60;
      ctx.fillStyle = 'rgba(100, 165, 235, 0.10)';
    }
    ctx.fillRect(pane.x, pane.y, pane.w, pane.h);
    ctx.restore();
  }

  function drawFixedShards() {
    if (!stained) {
      // 빈 유리: 파편 경계 없이 한 장의 투명한 유리처럼
      ctx.beginPath();
      for (const s of shards) {
        if (s.state !== 'fixed') continue;
        const p = s.local;
        ctx.moveTo(s.cx + p[0].x, s.cy + p[0].y);
        for (let i = 1; i < p.length; i++) ctx.lineTo(s.cx + p[i].x, s.cy + p[i].y);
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
      return;
    }

    for (const s of shards) {
      if (s.state !== 'fixed') continue;
      const p = s.local;
      const [r, g, b] = s.color;

      ctx.beginPath();
      ctx.moveTo(s.cx + p[0].x, s.cy + p[0].y);
      for (let i = 1; i < p.length; i++) ctx.lineTo(s.cx + p[i].x, s.cy + p[i].y);
      ctx.closePath();

      // 스테인드글라스 색유리 채움
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.66)`;
      ctx.fill();

      // 납선(리드) 대신 스테인드글라스의 골드 프레임
      ctx.strokeStyle = 'rgba(232, 192, 112, 0.8)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // 유리 면의 은은한 하이라이트
      ctx.beginPath();
      ctx.moveTo(s.cx + s.hi[0].x, s.cy + s.hi[0].y);
      ctx.lineTo(s.cx + s.hi[1].x, s.cy + s.hi[1].y);
      ctx.strokeStyle = 'rgba(255, 245, 220, 0.24)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }
  }

  function drawPaneOverlay() {
    const { x, y, w, h } = pane;
    ctx.save();

    ctx.strokeStyle = stained
      ? 'rgba(255, 214, 130, 0.68)'
      : 'rgba(205, 235, 255, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.shadowColor = stained
      ? 'rgba(255, 190, 90, 0.85)'
      : 'rgba(140, 200, 255, 0.8)';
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

  /* ---------- 스테인드글라스: 파편이 형태를 잃고 수채화처럼 번짐 ---------- */

  const smoothstep = (x) => {
    x = Math.max(0, Math.min(1, x));
    return x * x * (3 - 2 * x);
  };

  // 둥글기를 round(0=각진 다각형, 1=부드러운 유기적 형태)로 조절해 경로를 그린다
  function traceBlobPath(pts, round, scale) {
    const n = pts.length;
    if (round <= 0.02) {
      ctx.moveTo(pts[0].x * scale, pts[0].y * scale);
      for (let i = 1; i < n; i++) ctx.lineTo(pts[i].x * scale, pts[i].y * scale);
      ctx.closePath();
      return;
    }

    const r = Math.min(0.48, round * 0.48);
    const p0 = pts[0], prev0 = pts[n - 1];
    ctx.moveTo(
      (prev0.x + (p0.x - prev0.x) * (1 - r)) * scale,
      (prev0.y + (p0.y - prev0.y) * (1 - r)) * scale
    );

    for (let i = 0; i < n; i++) {
      const p = pts[i], next = pts[(i + 1) % n];
      const outX = (p.x + (next.x - p.x) * r) * scale;
      const outY = (p.y + (next.y - p.y) * r) * scale;
      ctx.quadraticCurveTo(p.x * scale, p.y * scale, outX, outY);

      if (i < n - 1) {
        const inX = (p.x + (next.x - p.x) * (1 - r)) * scale;
        const inY = (p.y + (next.y - p.y) * (1 - r)) * scale;
        ctx.lineTo(inX, inY);
      }
    }
    ctx.closePath();
  }

  // 파편의 꼭짓점들을 물결치는 둥근 물감 방울 쪽으로 서서히 변형시킨다
  function meltedShardPts(s, m) {
    const loc = s.local;
    const n = loc.length;
    const pts = new Array(n);

    let avg = 0;
    for (let i = 0; i < n; i++) avg += Math.hypot(loc[i].x, loc[i].y);
    avg /= n;

    for (let i = 0; i < n; i++) {
      const p = loc[i];
      if (m <= 0.001) { pts[i] = { x: p.x, y: p.y }; continue; }

      const ang = Math.atan2(p.y, p.x);
      const wob = Math.sin(s.seed * 13.7 + i * 2.3 + s.life * 1.6);
      const targetR = avg * (0.86 + 0.26 * wob) * (1 + 0.16 * m);
      const targetAng = ang + 0.3 * Math.sin(s.seed * 9.1 + s.life * 1.05 + i * 1.7);
      const tx = Math.cos(targetAng) * targetR;
      const ty = Math.sin(targetAng) * targetR;

      pts[i] = { x: p.x + (tx - p.x) * m, y: p.y + (ty - p.y) * m };
    }
    return pts;
  }

  function drawMeltingShard(s) {
    // m: 0 = 날카로운 파편, 1 = 완전히 풀려 번진 물감
    const m = smoothstep((s.life - 0.55) / 2.0);
    const pts = meltedShardPts(s, m);
    const [r, g, b] = s.color;

    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.rot);
    ctx.globalAlpha = s.alpha;

    // 1) 형태가 풀릴수록 파편의 색이 바깥으로 번지는 물감 후광
    if (m > 0.02) {
      const bleed = m * m;

      ctx.beginPath();
      traceBlobPath(pts, 1, 1 + 0.95 * m + 0.3 * bleed);
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(0.1 * bleed + 0.05 * m).toFixed(3)})`;
      ctx.fill();

      ctx.beginPath();
      traceBlobPath(pts, 1, 1 + 0.45 * m + 0.1 * bleed);
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(0.14 * bleed + 0.05 * m).toFixed(3)})`;
      ctx.fill();
    }

    // 2) 코어: 각진 형태가 점점 둥글고 물결치는 물감 덩어리로 녹아내림
    ctx.beginPath();
    traceBlobPath(pts, m, 1);
    const coreA = (0.58 + 0.16 * s.seed) * (1 - 0.5 * m);
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${coreA.toFixed(3)})`;
    ctx.fill();

    // 3) 금빛 프레임과 하이라이트는 형태가 풀리면서 사라짐
    const sharp = Math.max(0, 1 - m * 2.2);
    if (sharp > 0.01) {
      ctx.strokeStyle = `rgba(255, 216, 138, ${(0.92 * sharp).toFixed(3)})`;
      ctx.lineWidth = 1.15;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(s.hi[0].x, s.hi[0].y);
      ctx.lineTo(s.hi[1].x, s.hi[1].y);
      ctx.strokeStyle = `rgba(255, 245, 214, ${(0.68 * sharp).toFixed(3)})`;
      ctx.lineWidth = 1.05;
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawShard(s) {
    if (s.alpha <= 0.01) return;

    // 스테인드글라스가 흩날릴 때: 파편 자체가 형태를 잃고 물감처럼 번진다
    if (stained && s.state === 'air') {
      drawMeltingShard(s);
      return;
    }

    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.rot);
    ctx.globalAlpha = s.alpha;

    ctx.beginPath();
    ctx.moveTo(s.local[0].x, s.local[0].y);
    for (let i = 1; i < s.local.length; i++) {
      ctx.lineTo(s.local[i].x, s.local[i].y);
    }
    ctx.closePath();

    if (stained) {
      // 색유리 채움 + 은은한 발광
      const [r, g, b] = s.color;

      // 파편 발광은 고정 상태에서만 (흩뿌리기/합치기 중 렌더링 부담을 줄인다)
      ctx.shadowColor = `rgba(${r}, ${g}, ${b}, 0.75)`;
      ctx.shadowBlur = s.state === 'fixed' ? 10 : 0;
      const bright = s.state === 'fixed' ? 0.58 + 0.16 * s.seed : 0.68 + 0.14 * s.seed;
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${bright.toFixed(3)})`;
      ctx.fill();
      ctx.shadowBlur = 0;

      // 파편을 감싸는 골드 프레임
      ctx.lineWidth = 1.15;
      ctx.strokeStyle = 'rgba(255, 216, 138, 0.92)';
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 245, 214, 0.68)';
    } else {
      // 빈 유리 파편
      const bright = 0.10 + 0.10 * s.seed;
      ctx.fillStyle = `rgba(150, 200, 255, ${bright.toFixed(3)})`;
      ctx.fill();

      ctx.lineWidth = 0.9;
      ctx.strokeStyle = 'rgba(200, 234, 255, 0.75)';
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    }

    ctx.beginPath();
    ctx.moveTo(s.hi[0].x, s.hi[0].y);
    ctx.lineTo(s.hi[1].x, s.hi[1].y);
    ctx.lineWidth = 1.05;
    ctx.stroke();

    ctx.restore();
  }

  function drawCracks() {
    const { x, y, w, h } = pane;

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();

    // 충격 플래시
    for (const f of flashes) {
      const a = Math.max(0, 1 - f.age / 0.5);
      if (a <= 0.01) continue;
      const r = f.age * 260 + 12;
      const flash = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r);
      if (stained) {
        flash.addColorStop(0, `rgba(255, 236, 186, ${0.58 * a})`);
        flash.addColorStop(1, 'rgba(255, 196, 96, 0)');
      } else {
        flash.addColorStop(0, `rgba(235, 248, 255, ${0.5 * a})`);
        flash.addColorStop(1, 'rgba(180, 220, 255, 0)');
      }
      ctx.fillStyle = flash;
      ctx.beginPath();
      ctx.arc(f.x, f.y, r, 0, TWO_PI);
      ctx.fill();
    }

    // 균열선 (시작점에서 양쪽으로 뻗어 나가듯 자라남)
    // 스테인드글라스일 때는 금빛, 빈 유리일 때는 은백색
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = stained
      ? 'rgba(255, 190, 84, 0.95)'
      : 'rgba(170, 215, 255, 0.85)';
    ctx.shadowBlur = stained ? 11 : 8;

    for (const cl of crackLines) {
      const grow = Math.min(1, 0.15 + cl.age * 7);
      ctx.strokeStyle = stained
        ? `rgba(255, 214, 126, ${0.96 * Math.min(1, cl.age * 10)})`
        : `rgba(232, 246, 255, ${0.88 * Math.min(1, cl.age * 10)})`;
      ctx.lineWidth = stained ? 1.35 : 1.15;

      ctx.beginPath();
      ctx.moveTo(cl.sx + (cl.ax - cl.sx) * grow, cl.sy + (cl.ay - cl.sy) * grow);
      ctx.lineTo(cl.sx, cl.sy);
      ctx.lineTo(cl.sx + (cl.bx - cl.sx) * grow, cl.sy + (cl.by - cl.sy) * grow);
      ctx.stroke();
    }

    ctx.restore();
  }

  /* ---------- 이벤트 / 루프 ---------- */

  window.addEventListener('resize', resize);

  window.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;

    if (mode === 'air' || mode === 'return') buildPane();

    const { x, y, w, h } = pane;
    if (e.clientX < x || e.clientX > x + w ||
        e.clientY < y || e.clientY > y + h) return;

    addCracksAt(e.clientX, e.clientY);
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      if (mode !== 'air') disperse();
      return;
    }

    if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      e.preventDefault();
      startReassemble();
      return;
    }

    if (e.code === 'Digit1' || e.code === 'Numpad1') {
      e.preventDefault();
      stained = true;
      recolorShards();
      return;
    }

    if (e.code === 'Digit0' || e.code === 'Numpad0') {
      e.preventDefault();
      // 흩뿌려진 상태일 때만 반딧불이를 하나로 모은다
      startGather();
      return;
    }

    if (e.code === 'Minus' || e.code === 'NumpadSubtract' || e.key === '-') {
      e.preventDefault();
      // '-': 반딧불이를 랜덤 글씨 문구로 모은다
      startGather('text');
      return;
    }

    if (e.code === 'ArrowUp') {
      e.preventDefault();
      // 0으로 반딧불이를 모은 뒤 ↑를 누르면 무작위 다중 불꽃놀이
      queueFinale();
      return;
    }

    if (e.code === 'Escape') {
      e.preventDefault();
      stained = false;
      buildPane();
    }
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
