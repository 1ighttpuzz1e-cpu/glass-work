@ -0,0 +1,627 @@
# Glass Shatter Particles

> 클릭 한 번이면 유리가 깨지고, 스페이스바를 누르면 파편이 공중으로 흩어지는 인터랙티브 파티클 프로젝트.

---

## 1. 컨셉

유리창 한 장이 화면 중앙에 떠 있다. 마우스로 클릭하면 충격점을 중심으로 균열이 퍼지고 유리가 수백 개의 삼각 파편으로 부서져 중력에 따라 낙하한다. 이어서 스페이스바를 누르면 바닥에 쌓여 있던 파편들이 일제히 공중으로 솟구쳐 흩날리며 사라진다.

- **장르**: 제너레이티브 비주얼 / 인터랙티브 파티클 데모
- **기술 스택**: Vanilla JavaScript + Canvas 2D (외부 라이브러리 없음)
- **핵심 감각**: 유리의 투명함과 날카로움, 깨지는 순간의 충격, 파편이 공기 중에 흩어지는 가벼움

---

## 2. 인터랙션

| 입력 | 상태 | 연출 |
| --- | --- | --- |
| **마우스 클릭** | `intact` → `broken` | 클릭 지점에서 방사형 크랙 + 충격 플래시 + 화면 흔들림. 파편이 충격점에서 멀어질수록 강하게 튕겨 나가며 낙하·바닥 반발. |
| **스페이스바** | `intact`/`broken` → `air` | 모든 파편이 위쪽으로 강한 초기 속도를 받고 회전하며 공중으로 흩어짐. 1.1초 후 서서히 페이드 아웃. |
| **클릭 (깨진 뒤)** | `broken`/`air` → `intact` → `broken` | 유리가 즉시 복원된 뒤 클릭 지점에서 다시 깨진다. 데모를 반복 관찰할 수 있게 한다. |
| **리사이즈** | 전체 | 화면 크기에 맞춰 유리 패널과 파편을 재생성한다. |

### 상태 다이어그램

```
        click                 space
intact ─────────▶ broken ─────────────▶ air
  ▲                  │                    │
  │   click (reset)  │                    │ all faded
  └──────────────────┴──── buildPane ◀────┘
```

---

## 3. 화면 구성

```
┌──────────────────────────────────────────┐
│                                          │
│              (배경 그라데이션)            │
│          ┌────────────────────┐          │
│          │                    │          │
│          │   유리 패널 (16:10) │          │
│          │   반투명 + 테두리   │          │
│          │   대각선 하이라이트  │          │
│          └────────────────────┘          │
│                                          │
│      CLICK — 유리 깨기 · SPACE — 흩뿌리기 │
└──────────────────────────────────────────┘
```

- 유리 패널: 화면 너비의 62%(최대 820px), 높이의 54%(최대 520px), 중앙에서 약간 위
- 하단 중앙에 조작 안내 문구를 낮은 대비로 고정

---

## 4. 시각 설계

### 4.1 파편 (Shard)

- 유리를 **지터드 그리드(14 × 9)** 로 나눈 뒤 각 셀을 두 개의 삼각형으로 분할 → 총 252개의 파편
- 가장자리 정점은 고정하고 내부 정점만 ±34% 흔들어 불규칙한 삼각형을 만든다
- 파편별 렌더링
  - 채움: `rgba(150, 200, 255, 0.10 ~ 0.20)` — 파편마다 밝기를 조금씩 다르게
  - 외곽선: `rgba(200, 234, 255, 0.75)`, 0.9px — 유리의 날카로운 모서리
  - 스펙큘러: 삼각형 한 변을 따라 흰색 1.1px 선 — 빛 반사
- 회전은 파편 중심(centroid) 기준이며, 정점 좌표를 중심 상대 좌표로 미리 저장해 둔다

### 4.2 크랙 (Crack)

- 충격점에서 바깥으로 뻗는 **11개의 방사형 균열**, 각 균열은 7구간으로 꺾이며 퍼진다
- 충격점 주변에 **2개의 동심원 균열**(22각형 지터)을 추가
- 수명 0.66초 동안 서서히 사라지며, 초기에는 충격점에서 방사형 플래시가 번진다
- `shadowBlur`를 이용한 옅은 발광으로 유리 단면의 빛을 표현

### 4.3 배경 / 유리 패널

- 배경: `#0d1522 → #04060a` 방사형 그라데이션
- 미파손 상태에서는 파편을 하나의 경로로 합쳐 균일하게 채워 **이음새 없는 한 장의 유리**처럼 보이게 한다
- 패널 위에 테두리 발광, 대각선 광택 띠, 좌상단 모서리 하이라이트를 덧그린다
- 파손과 동시에 패널 오버레이는 사라지고 파편만 남는다

---

## 5. 기술 설계

### 5.1 파편 생성

1. `(cols+1) × (rows+1)` 정점 그리드를 만든다. 테두리 정점은 고정, 내부는 지터.
2. 각 셀을 `a-b-e`, `a-e-d` 두 삼각형으로 분할한다.
3. 삼각형마다 중심, 중심 기준 로컬 정점, 면적, 시드, 물리 상태를 가진 객체를 만든다.

### 5.2 물리

| 상태 | 중력 | 감쇠 | 특징 |
| --- | --- | --- | --- |
| `fixed` | — | — | 유리 패널 위치에 고정 |
| `broken` | 1500 px/s² | 공기 저항 0.995/프레임 | 바닥(`H - 24`)에서 반발 계수 0.28, 수평 0.7, 회전 0.55로 튕김 |
| `air` | 320 px/s² | 수평 0.985/프레임 | 위쪽 초기 속도 420~860 px/s + 좌우 분산, 1.1초 후 페이드 |

- 모든 물리량은 `dt` 기반으로 계산해 프레임레이트에 독립적
- `dt`는 최대 33ms로 클램프해 탭 전환 후 파편이 순간이동하지 않게 한다

### 5.3 입력 / 렌더링

- `pointerdown`으로 클릭과 터치를 동시에 처리
- `keydown`에서 `e.code === 'Space'`일 때 `preventDefault()`
- `requestAnimationFrame` 루프: `update(dt)` → `draw()`
- DPR(최대 2)을 반영해 고해상도 화면에서도 선명하게 렌더링
- 화면 흔들림은 전체 캔버스를 작은 난수 오프셋으로 이동시켜 표현하고 시간에 따라 감쇠

---

## 6. 전체 코드

아래 코드를 `index.html`로 저장하면 바로 실행된다.

```html
<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Glass Shatter Particles</title>
  <style>
    html, body { margin: 0; height: 100%; overflow: hidden; background: #04060a; }
    canvas { display: block; touch-action: none; }
    .hint {
      position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%);
      color: rgba(200, 225, 255, 0.5);
      font: 12px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
      letter-spacing: 0.14em; white-space: nowrap;
      pointer-events: none; user-select: none;
    }
  </style>
</head>
<body>
  <canvas id="c"></canvas>
  <div class="hint">CLICK — 유리 깨기 &nbsp;·&nbsp; SPACE — 공중으로 흩뿌리기</div>

  <script>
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
  </script>
</body>
</html>
```

---

## 7. 실행 방법

1. 위 전체 코드를 `index.html`로 저장한다.
2. 브라우저에서 파일을 연다. (별도 서버·빌드 불필요)
3. 화면을 클릭해 유리를 깨고, 스페이스바를 눌러 파편을 공중으로 흩뿌린다.

---

## 8. 튜닝 포인트

| 상수 | 위치 | 기본값 | 역할 |
| --- | --- | --- | --- |
| `cols`, `rows` | `buildShards` | 14, 9 | 파편 수와 크기 (늘리면 잘게 부서짐) |
| 지터 계수 | `buildShards` | 0.34 | 파편 모양의 불규칙함 |
| `1500` | `update` | 1500 | 깨진 파편의 중력 |
| `reach` | `shatter` | 0.85 × max(w,h) | 충격이 미치는 범위 |
| `620` / `380` | `shatter` | — | 충격점 근처 파편의 튕김 강도 |
| `-rand(420, 860)` | `disperse` | — | 스페이스바 상승 속도 |
| `320` | `update` (`air`) | 320 | 공중 흩어짐 단계의 낮은 중력 |
| `1.1` / `0.45` | `update` (`air`) | — | 페이드 시작 시점 / 속도 |
| `createCracks` `count` | `createCracks` | 11 | 방사형 균열 개수 |

---

## 9. 확장 아이디어

- **WebGL / Three.js 전환**: 파편을 실제 3D 메쉬로 만들고 굴절·환경 반사(transmission)를 적용
- **사운드**: 크랙 강도에 따른 유리 깨지는 효과음과 스페이스바의 공기 흩날림 사운드
- **Voronoi 파괴**: 그리드 대신 실제 Voronoi 분할로 더 자연스러운 유리 파편 생성
- **슬로 모션**: 클릭 순간 0.15초간 시간 스케일을 낮춰 파편이 퍼지는 과정 강조
- **색수차**: 깨지는 순간 RGB 채널을 살짝 어긋나게 그려 충격감 강화
- **마우스 트래킹**: 미파손 유리가 마우스 위치에 따라 살짝 반사광을 이동

---

## 10. 완료 기준

- [ ] 클릭 시 충격점에서 크랙이 퍼지고 파편이 사방으로 튕겨 낙하한다
- [ ] 파편이 바닥에서 자연스럽게 튕기고 회전이 감쇠한다
- [ ] 스페이스바를 누르면 모든 파편이 공중으로 흩어지며 페이드 아웃한다
- [ ] 미파손 상태에서는 유리가 한 장의 패널처럼 보인다
- [ ] 창 크기를 바꿔도 레이아웃과 파편이 정상 재생성된다
- [ ] 외부 라이브러리 없이 단일 HTML 파일로 동작한다