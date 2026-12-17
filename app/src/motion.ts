/**
 * 整理の動き。小さなおばけはふだんも画面の中を自由にうろついていて、整理が来ると
 * 置き場所が変わった項目だけを1つずつ掴んで持ち上げ、運んで下ろす。周りが詰まって位置がずれただけの項目と、
 * 未分類に置かれた項目は、おばけを使わずにすっと寄せる（未分類は整理の行き先ではない）。
 * 行き先が見えていなければ地図を自動でスクロールする。
 *
 * React の描画の外で DOM を直接動かす：描画前の位置（before）を取っておき、描画後に差分だけ動かす。
 */

const EASE = 'cubic-bezier(.4,0,.2,1)';
const SHADOW = '0 10px 20px rgba(0,0,0,.35)';
/** 1回の整理でおばけが運ぶ数。残りは最後にまとめて滑らせる（ずっと待たされないため）。 */
const CARRY_LIMIT = 6;

export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 動かす対象の要素は data-n（項目の id、未分類の行は 'z' + 行の id）を、まだ整理されていない行は data-w（行の id）を持つ。 */
export function rects(root: HTMLElement): Map<string, DOMRect> {
  const m = new Map<string, DOMRect>();
  for (const el of root.querySelectorAll<HTMLElement>('[data-n]')) m.set(el.dataset.n!, el.getBoundingClientRect());
  for (const el of root.querySelectorAll<HTMLElement>('[data-w]')) m.set('w' + el.dataset.w, el.getBoundingClientRect());
  return m;
}

/** 話題の中の矢印を描き直す。各 .flow は data-edges に矢印（上位の箱どうし）を持つ。 */
export function drawArrows(root: HTMLElement | null): void {
  if (!root) return;
  for (const f of root.querySelectorAll<HTMLElement>('.flow')) {
    const svg = f.querySelector('svg')!;
    const r0 = f.getBoundingClientRect();
    const edges = JSON.parse(f.dataset.edges || '[]') as { a: string; b: string; label: string }[];
    svg.setAttribute('width', String(f.offsetWidth));
    svg.setAttribute('height', String(f.offsetHeight));
    let h =
      '<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="#ff4f00"/></marker></defs>';
    for (const e of edges) {
      const A = f.querySelector(`.box[data-n="${CSS.escape(e.a)}"]`);
      const B = f.querySelector(`.box[data-n="${CSS.escape(e.b)}"]`);
      if (!A || !B) continue;
      const a = A.getBoundingClientRect();
      const b = B.getBoundingClientRect();
      let x1 = a.right - r0.left, y1 = a.top + a.height / 2 - r0.top;
      let x2 = b.left - r0.left, y2 = b.top + b.height / 2 - r0.top;
      let d: string;
      if (x2 < x1 + 10) {
        x1 = a.left + a.width / 2 - r0.left;
        x2 = b.left + b.width / 2 - r0.left;
        if (b.top > a.bottom) { y1 = a.bottom - r0.top; y2 = b.top - r0.top; }
        else { y1 = a.top - r0.top; y2 = b.bottom - r0.top; }
        const my = (y1 + y2) / 2;
        d = `M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}`;
      } else {
        const mx = (x1 + x2) / 2;
        d = `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
      }
      h += `<path d="${d}" fill="none" stroke="#ff4f00" stroke-width="2" marker-end="url(#ah)"/>`;
      if (e.label) h += `<text x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2 - 6}" text-anchor="middle">${esc(e.label)}</text>`;
    }
    svg.innerHTML = h;
  }
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

interface Move {
  el: HTMLElement;
  dx: number;
  dy: number;
  from: DOMRect;
  isNew: boolean;
  real: boolean;
  held: boolean;
}

const hold = (m: Move) => `translate(${m.dx}px,${m.dy}px)`;

/** 待っている項目を元の場所（画面上の位置）に留め直す。地図をスクロールしたときに使う。 */
function rehold(list: Move[]) {
  for (const m of list) {
    if (!m.held) continue;
    m.el.style.transform = '';
    const n = m.el.getBoundingClientRect();
    m.dx = m.from.left - n.left;
    m.dy = m.from.top - n.top;
    m.el.style.transform = hold(m);
  }
}

function scrollBy(scroller: HTMLElement, d: number, list?: Move[]): Promise<void> {
  if (!d || scroller.scrollHeight <= scroller.clientHeight + 2) return Promise.resolve();
  const s0 = scroller.scrollTop;
  const s1 = Math.max(0, Math.min(scroller.scrollHeight - scroller.clientHeight, s0 + d));
  if (s1 === s0) return Promise.resolve();
  const t0 = performance.now();
  const ms = reduced() ? 0 : 420;
  return new Promise((res) => {
    const step = (t: number) => {
      const k = ms ? Math.min(1, (t - t0) / ms) : 1;
      const e = k < 0.5 ? 2 * k * k : 1 - ((-2 * k + 2) ** 2) / 2;
      scroller.scrollTop = s0 + (s1 - s0) * e;
      if (list) rehold(list);
      if (k < 1) requestAnimationFrame(step);
      else res();
    };
    requestAnimationFrame(step);
  });
}

function need(scroller: HTMLElement, top: number, bot: number): number {
  const c = scroller.getBoundingClientRect();
  return top < c.top + 8 ? top - c.top - 40 : bot > c.bottom - 8 ? bot - c.bottom + 40 : 0;
}

export interface PlayArgs {
  /** 動かす項目を探す範囲（地図と未分類）。 */
  root: HTMLElement;
  /** 自動スクロールする地図。 */
  scroller: HTMLElement;
  /** おばけ。隠しているときは null で、項目はおばけを待たずにまとめて寄せる。 */
  obake: HTMLElement | null;
  /** 描く前の位置（rects）。新しく来た項目は、その行が地図の「未分類」か「まだ整理されていない行」にあった場所から運ぶ。 */
  before: Map<string, DOMRect>;
  /** 前の整理での置き場所（query.locations）。 */
  prevLoc: Map<string, string>;
  nowLoc: Map<string, string>;
}

let playing = 0;
/** 整理の動きの最中か。うろつきはこの間止まる。持ち主は playing を進めた側（play / stopMotion）。 */
let working = false;
let cur: Animation | null = null;

/** おばけの今の位置（動いている途中でも）。 */
function obakeAt(obake: HTMLElement): [number, number] {
  const t = getComputedStyle(obake).transform;
  if (!t || t === 'none') return [innerWidth - 40, 60];
  const m = new DOMMatrix(t);
  return [m.e, m.f];
}

function obakeTo(obake: HTMLElement, x: number, y: number, ms: number, easing = EASE) {
  const [x0, y0] = obakeAt(obake);
  cur?.cancel();
  obake.style.transform = `translate(${x}px,${y}px)`;
  const a = obake.animate([{ transform: `translate(${x0}px,${y0}px)` }, { transform: `translate(${x}px,${y}px)` }], {
    duration: ms,
    easing,
  });
  cur = a;
  return a.finished.catch(() => {});
}

const clampX = (x: number) => Math.max(30, Math.min(innerWidth - 30, x));
const clampY = (y: number) => Math.max(40, Math.min(innerHeight - 20, y));

/** ふだんのおばけ：画面の中を自由に漂う。整理の動きの間は止まり、終わると今の場所からまた漂い出す。 */
export function startWander(obake: HTMLElement): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let alive = true;
  obake.hidden = false;
  const [x0, y0] = obakeAt(obake);
  obake.style.transform = `translate(${clampX(x0)}px,${clampY(y0)}px)`;
  const step = () => {
    timer = setTimeout(async () => {
      if (!working && !reduced()) {
        const [x, y] = obakeAt(obake);
        // たいていは近くへふらっと、ときどき遠くへ
        const r = Math.random() < 0.3 ? Math.max(innerWidth, innerHeight) : 180;
        const nx = clampX(x + (Math.random() * 2 - 1) * r);
        const ny = clampY(y + (Math.random() * 2 - 1) * r);
        await obakeTo(obake, nx, ny, Math.min(4500, 900 + Math.hypot(nx - x, ny - y) * 8), 'ease-in-out');
      }
      if (alive) step();
    }, 800 + Math.random() * 2200);
  };
  step();
  const onResize = () => {
    if (working) return;
    const [x, y] = obakeAt(obake);
    cur?.cancel();
    obake.style.transform = `translate(${clampX(x)}px,${clampY(y)}px)`;
  };
  addEventListener('resize', onResize);
  return () => {
    alive = false;
    clearTimeout(timer);
    removeEventListener('resize', onResize);
  };
}

export async function play({ root, scroller, obake, before, prevLoc, nowLoc }: PlayArgs): Promise<void> {
  if (reduced() || !Element.prototype.animate) {
    const el = root.querySelector<HTMLElement>('.new');
    if (el) {
      const r = el.getBoundingClientRect();
      void scrollBy(scroller, need(scroller, r.top, r.bottom));
    }
    return;
  }
  const token = ++playing;
  const moves: Move[] = [];
  for (const el of root.querySelectorAll<HTMLElement>('[data-n]')) {
    const key = el.dataset.n!;
    const now = el.getBoundingClientRect();
    const old = before.get(key);
    // 新しいかどうかは「前の画面に出ていたか」ではなく「前の整理に居たか」で決める（ツリーとフロー図では出る項目が違う）
    const known = prevLoc.has(key);
    let from: DOMRect | null = null;
    let isNew = false;
    if (old) from = old;
    else if (!known && el.dataset.src) {
      // 未分類にあった行が話題に入るときは未分類から、まだ整理されていなかった行はその欄から掴む
      const src = before.get('z' + el.dataset.src) ?? before.get('w' + el.dataset.src);
      if (src) {
        // スクロールで隠れていた行は、地図の見えている端から運ぶ
        const c = scroller.getBoundingClientRect();
        const top = Math.max(c.top, Math.min(c.bottom - src.height, src.top));
        from = new DOMRect(src.left, top, src.width, src.height);
        isNew = true;
      }
    }
    if (!from) continue;
    const dx = from.left - now.left;
    const dy = from.top - now.top;
    if (Math.abs(dx) + Math.abs(dy) < 3) continue;
    // 未分類へ置くのは整理の行き先ではないので、おばけは運ばない
    const toLoose = nowLoc.get(key) === '~';
    const real = !toLoose && (isNew || (known && prevLoc.get(key) !== nowLoc.get(key)));
    moves.push({ el, dx, dy, from, isNew, real, held: true });
  }
  if (!moves.length) return;

  for (const m of moves.filter((m) => !m.real)) {
    m.held = false;
    m.el.animate([{ transform: hold(m) }, { transform: 'none' }], { duration: 280, easing: EASE });
  }
  const carry = moves.filter((m) => m.real);
  if (!carry.length) {
    setTimeout(() => drawArrows(root), 300);
    return;
  }
  for (const m of carry) {
    m.el.style.transform = hold(m);
    if (m.isNew) m.el.style.opacity = '.45';
    if (getComputedStyle(m.el).position === 'static') m.el.style.position = 'relative';
    m.el.classList.add('moving');
    m.el.style.zIndex = '3';
  }
  const drop = (m: Move, ms: number) => {
    m.held = false;
    const a = m.el.animate([{ transform: hold(m), opacity: m.isNew ? 0.45 : 1 }, { transform: 'none', opacity: 1 }], {
      duration: ms,
      easing: EASE,
    });
    m.el.style.transform = m.el.style.opacity = m.el.style.zIndex = '';
    return a.finished.catch(() => {}).then(() => m.el.classList.remove('moving'));
  };
  if (!obake) {
    working = false; // 運んでいる途中で隠された前の動きの分
    const r = carry[0].el.getBoundingClientRect();
    await scrollBy(scroller, need(scroller, r.top - carry[0].dy, r.bottom - carry[0].dy), carry);
    if (token !== playing) return;
    await Promise.all(carry.map((m) => drop(m, 500)));
    drawArrows(root);
    return;
  }
  working = true;
  obake.hidden = false;
  obake.classList.remove('grab');
  for (const m of carry.slice(0, CARRY_LIMIT)) {
    if (token !== playing) return;
    const r0 = m.el.getBoundingClientRect();
    await scrollBy(scroller, need(scroller, r0.top - m.dy, r0.bottom - m.dy), carry);
    if (token !== playing) return;
    const r = m.el.getBoundingClientRect();
    const x = r.left + Math.min(r.width / 2, 60);
    const y = r.top + 5; // 文字を隠さないよう、項目の上の縁を持つ
    await obakeTo(obake, x, y, 520);
    if (token !== playing) return;
    // 掴む：両手で持ち、項目を少し持ち上げる
    obake.classList.add('grab');
    await m.el
      .animate([{ transform: hold(m), boxShadow: 'none' }, { transform: hold(m) + ' scale(1.07)', boxShadow: SHADOW }], {
        duration: 180,
        easing: EASE,
      })
      .finished.catch(() => {});
    // 運ぶ：おばけと同じ時間・同じ曲線で動かし、着いたら下ろす
    const dur = 1000;
    m.held = false;
    m.el.style.transform = m.el.style.opacity = '';
    const a = m.el.animate(
      [
        { transform: hold(m) + ' scale(1.07)', boxShadow: SHADOW, easing: EASE },
        { transform: 'scale(1.07)', boxShadow: SHADOW, offset: 0.8, easing: 'ease-out' },
        { transform: 'none', boxShadow: 'none' },
      ],
      { duration: dur * 1.25 },
    );
    await obakeTo(obake, x - m.dx, y - m.dy, dur);
    obake.classList.remove('grab');
    await a.finished.catch(() => {});
    m.el.classList.remove('moving');
    m.el.style.zIndex = '';
    await wait(120);
    drawArrows(root);
  }
  if (token !== playing) return;
  const rest = carry.slice(CARRY_LIMIT);
  if (rest.length) await Promise.all(rest.map((m) => drop(m, 700)));
  drawArrows(root);
  // おばけはその場に残り、また漂い出す
  working = false;
}

/** 動きを途中でやめる（全部消したとき等）。おばけはその場に残り、また漂う。 */
export function stopMotion(obake: HTMLElement | null) {
  playing++;
  working = false;
  obake?.classList.remove('grab');
}
