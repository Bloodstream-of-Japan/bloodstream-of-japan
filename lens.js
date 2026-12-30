// ===== 電車の拡大メガネ =====
// 地図の電車は小さいまま、指した1本だけを丸いレンズの中に大きく描く。
//   マウス: 電車を指すと出て、離れると消える。クリックすると出たままになる
//   スマホ: 電車をタップすると出る。何もない所か ✕ をタップすると消える
// レンズは出た場所に止まり、選んだ電車とは細い線でつながる（電車が速くても絵を落ち着いて見られるように）。
// 絵は開いたときに1回だけ描き、毎コマ動かすのは線・輪・枕木の位置だけにして動きを軽く保つ。

const LENS_REACH = { mouse: 16, touch: 30 }; // 電車がこの距離(px)以内なら「指した」とみなす
const LENS_REST_MS = 90;      // マウスがこれだけ止まったら電車を探す
const LENS_WAIT_MS = 1500;    // 止まったあと、近づいてくる電車を待つ時間
const LENS_LEAVE_PX = 48;     // 出た場所からこれだけ離れたら消す
const LENS_CAR_SCALE = 0.0168; // レンズの直径に対する、車両の絵の1単位の大きさ
const LENS_SLEEPER_PX = 22;   // 枕木の間隔（style.css の .lens-sleepers と同じ値）

// describe(line) は { title, detail, livery } を返す。onOpen はレンズが出るたびに呼ばれる
function createTrainLens(map, describe, onOpen) {
  const make = (className, parent, tag = "div") => {
    const el = document.createElement(tag);
    el.className = className;
    parent.appendChild(el);
    return el;
  };
  const root = make("train-lens", document.body);
  const tether = make("lens-tether", root);
  const ring = make("lens-ring", root);
  const panel = make("lens-panel", root);
  const glass = make("lens-glass", panel);
  const scene = make("lens-scene", glass);
  const sleepers = make("lens-sleepers", make("lens-ground", scene));
  const canvas = make("lens-train", scene, "canvas");
  const caption = make("lens-caption", panel);
  const title = make("lens-title", caption);
  const detail = make("lens-detail", caption);
  const closeBtn = make("lens-close", panel, "button");
  closeBtn.textContent = "✕";
  closeBtn.setAttribute("aria-label", "Close");
  closeBtn.addEventListener("click", close);
  window.addEventListener("keydown", e => { if (e.key === "Escape") close(); });

  let sprites = [];
  let train = null, pinned = false;
  let caughtAt = null;          // 電車をつかまえたときのマウスの位置
  let pointer = null;           // いまのマウスの位置と、止まった時刻
  let center = { x: 0, y: 0 }, radius = 0;
  let last = null, scroll = 0;

  function nearest(point, reach) {
    let best = null, bestD = reach;
    for (const s of sprites) {
      if (!s.memo) continue; // 飛行機は対象外
      const p = map.project(s.coords);
      const d = Math.hypot(p.x - point.x, p.y - point.y);
      if (d < bestD) { best = s.memo; bestD = d; }
    }
    return best;
  }

  function drawTrain(livery) {
    const size = glass.clientWidth;
    const dpr = Math.max(2, window.devicePixelRatio || 1);
    canvas.width = canvas.height = size * dpr;
    const ctx = canvas.getContext("2d");
    const unit = size * LENS_CAR_SCALE;
    ctx.scale(dpr * unit, dpr * unit);
    // 先頭車をレンズいっぱいに置く。後ろの車両はレンズの縁で切れて、続きがあるように見える
    const x = 0.925 * size / unit - CAR_W, y = 0.64 * size / unit - CAR_H - 3.2;
    drawCar(ctx, x - CAR_W - 1, y, livery, { flip: true, tail: true });
    drawCar(ctx, x, y, livery, {});
  }

  function fill() {
    const info = describe(train.line);
    root.style.setProperty("--line", train.line.color);
    scene.dataset.track = info.livery.track || "rail";
    title.textContent = info.title;
    detail.textContent = info.detail;
    drawTrain(info.livery);
  }

  // 指した場所の上（入らなければ下）に、画面からはみ出さないように置く
  function place(point) {
    const w = panel.offsetWidth, h = panel.offsetHeight, gap = 34, edge = 10;
    const sidebar = document.getElementById("sidebar");
    const covered = sidebar && !document.body.classList.contains("ui-hidden") && !sidebar.classList.contains("collapsed") && window.innerWidth > 768;
    const minX = (covered ? sidebar.offsetWidth : 0) + edge;
    const dock = document.getElementById("quickDock"); // スマホの下のスライダーに重ねない（出ていないときは高さ0）
    const bottom = window.innerHeight - (dock && dock.offsetHeight ? dock.offsetHeight + 10 : 0);
    const left = Math.max(minX, Math.min(window.innerWidth - w - edge, point.x - w / 2));
    let top = point.y - gap - h;
    if (top < edge) top = Math.max(edge, Math.min(bottom - h - edge, point.y + gap));
    // 上にも下にも入らない低い画面では、横に逃がす
    const covers = point.y > top - 10 && point.y < top + h + 10;
    const side = point.x + gap + w + edge < window.innerWidth ? point.x + gap : Math.max(minX, point.x - gap - w);
    const x = covers ? side : left;
    panel.style.transform = `translate(${Math.round(x)}px, ${Math.round(top)}px)`;
    radius = glass.offsetWidth / 2;
    center = { x: x + w / 2, y: top + glass.offsetTop + radius };
  }

  function open(next, point, pin) {
    train = next;
    pinned = pin;
    caughtAt = point;
    last = null;
    root.classList.add("open");
    root.classList.toggle("pinned", pin);
    fill();
    place(point);
    follow(0, 0);
    onOpen();
  }

  function close() {
    train = null;
    pinned = false;
    root.classList.remove("open", "pinned");
  }

  // 選んだ電車に線と輪を合わせ、走っていれば枕木を流す
  function follow(dt, simDt) {
    const s = sprites.find(v => v.memo === train);
    const at = s && map.project(s.coords);
    const seen = at && at.x > -20 && at.y > -20 && at.x < window.innerWidth + 20 && at.y < window.innerHeight + 20;
    root.classList.toggle("lost", !seen);
    if (!s) { last = null; return; }
    if (seen) {
      const dx = at.x - center.x, dy = at.y - center.y, d = Math.hypot(dx, dy) || 1;
      const length = Math.max(0, d - radius - 11); // レンズの縁から輪の縁まで
      ring.style.transform = `translate(${at.x}px, ${at.y}px)`;
      tether.style.transform = `translate(${center.x + (dx / d) * radius}px, ${center.y + (dy / d) * radius}px) rotate(${Math.atan2(dy, dx)}rad) scaleX(${length})`;
    }
    scene.classList.toggle("left", !!train.left);
    if (last && simDt > 0) {
      const metresPerSec = trackDist(last, s.coords) / simDt; // 地図の中での実際の速さ
      scroll = (scroll + Math.min(260, metresPerSec * 8) * dt) % LENS_SLEEPER_PX;
      sleepers.style.transform = `translateX(${-scroll}px)`;
    }
    last = s.coords;
  }

  return {
    isOpen: () => train !== null,
    close,
    refresh() { if (train) fill(); }, // 言語を切り替えたとき

    // クリック・タップ。電車をつかまえたら true
    tap(point, isTouch) {
      const found = nearest(point, isTouch ? LENS_REACH.touch : LENS_REACH.mouse)
        // 表示中の電車はもう先へ進んでいるので、同じ場所のクリックなら「出したまま」にする
        || (train && !pinned && Math.hypot(point.x - caughtAt.x, point.y - caughtAt.y) < LENS_REACH.mouse ? train : null);
      if (found) open(found, point, true);
      else close();
      pointer = null;
      return found !== null;
    },

    hover(point) {
      pointer = { ...point, since: performance.now() };
      if (train && !pinned && Math.hypot(point.x - caughtAt.x, point.y - caughtAt.y) > LENS_LEAVE_PX) close();
    },

    leave() {
      pointer = null;
      if (!pinned) close();
    },

    // 毎コマ呼ぶ。dt は実際の秒数、simDt は地図の中で進んだ秒数
    update(list, now, dt, simDt) {
      sprites = list;
      if (pointer && !pinned && !map.isMoving()) {
        const rested = now - pointer.since;
        const moved = !train || Math.hypot(pointer.x - caughtAt.x, pointer.y - caughtAt.y) > 12;
        if (rested > LENS_REST_MS && moved) {
          const found = nearest(pointer, LENS_REACH.mouse);
          if (found && found !== train) open(found, { x: pointer.x, y: pointer.y }, false);
        }
        if (rested > LENS_WAIT_MS) pointer = null;
      }
      if (train) follow(dt, simDt);
    }
  };
}
