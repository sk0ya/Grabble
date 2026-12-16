/**
 * 整理の動き。マスターハンド（白い手袋）が右上から出てきて、置き場所が変わった項目だけを1つずつ
 * 掴んで持ち上げ、運んで下ろす。周りが詰まって位置がずれただけの項目は、手を使わずにすっと寄せる。
 * 行き先が見えていなければ地図を自動でスクロールする。
 *
 * React の描画の外で DOM を直接動かす：描画前の位置（before）を取っておき、描画後に差分だけ動かす。
 */

const EASE = 'cubic-bezier(.4,0,.2,1)';
const SHADOW = '0 10px 20px rgba(0,0,0,.35)';
/** 1回の整理で手が運ぶ数。残りは最後にまとめて滑らせる（ずっと待たされないため）。 */
const HAND_LIMIT = 6;

export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 動かす対象の要素は data-n（項目の id、未分類の行は 'z' + 行の id）を持つ。 */
export function rects(root: HTMLElement): Map<string, DOMRect> {
  const m = new Map<string, DOMRect>();
  for (const el of root.querySelectorAll<HTMLElement>('[data-n]')) m.set(el.dataset.n!, el.getBoundingClientRect());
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
  /** 打った行の一覧。新しく来た項目はここから運ぶ。 */
  lines: HTMLElement;
  hand: HTMLElement;
  before: Map<string, DOMRect>;
  /** 前の整理での置き場所（query.locations）。 */
  prevLoc: Map<string, string>;
  nowLoc: Map<string, string>;
}

let playing = 0;
let hx = 0;
let hy = 0;

function handTo(hand: HTMLElement, x: number, y: number, ms: number) {
  const a = hand.animate([{ transform: `translate(${hx}px,${hy}px)` }, { transform: `translate(${x}px,${y}px)` }], {
    duration: ms,
    easing: EASE,
    fill: 'forwards',
  });
  hx = x;
  hy = y;
  return a.finished.catch(() => {});
}

export async function play({ root, scroller, lines, hand, before, prevLoc, nowLoc }: PlayArgs): Promise<void> {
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
      const src = lines.querySelector(`[data-l="${CSS.escape(el.dataset.src)}"] span`);
      if (src) {
        from = src.getBoundingClientRect();
        isNew = true;
      }
    }
    if (!from) continue;
    const dx = from.left - now.left;
    const dy = from.top - now.top;
    if (Math.abs(dx) + Math.abs(dy) < 3) continue;
    const real = isNew || (known && prevLoc.get(key) !== nowLoc.get(key));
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
    m.el.style.position ||= 'relative';
    m.el.style.zIndex = '3';
  }
  const drop = (m: Move, ms: number) => {
    m.held = false;
    const a = m.el.animate([{ transform: hold(m), opacity: m.isNew ? 0.45 : 1 }, { transform: 'none', opacity: 1 }], {
      duration: ms,
      easing: EASE,
    });
    m.el.style.transform = m.el.style.opacity = m.el.style.zIndex = '';
    return a.finished.catch(() => {});
  };
  const home = (): [number, number] => [innerWidth + 60, -60];
  if (hand.hidden) {
    [hx, hy] = home();
    hand.style.transform = `translate(${hx}px,${hy}px)`;
    hand.hidden = false;
  }
  hand.classList.remove('grab');
  for (const m of carry.slice(0, HAND_LIMIT)) {
    if (token !== playing) return;
    const r0 = m.el.getBoundingClientRect();
    await scrollBy(scroller, need(scroller, r0.top - m.dy, r0.bottom - m.dy), carry);
    if (token !== playing) return;
    const r = m.el.getBoundingClientRect();
    const x = r.left + Math.min(r.width / 2, 60);
    const y = r.top + r.height / 2;
    await handTo(hand, x, y, 520);
    if (token !== playing) return;
    // 掴む：手を握り、項目を少し持ち上げる
    hand.classList.add('grab');
    await m.el
      .animate([{ transform: hold(m), boxShadow: 'none' }, { transform: hold(m) + ' scale(1.07)', boxShadow: SHADOW }], {
        duration: 180,
        easing: EASE,
      })
      .finished.catch(() => {});
    // 運ぶ：手と同じ時間・同じ曲線で動かし、着いたら下ろす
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
    await handTo(hand, x - m.dx, y - m.dy, dur);
    hand.classList.remove('grab');
    await a.finished.catch(() => {});
    m.el.style.zIndex = '';
    await wait(120);
    drawArrows(root);
  }
  if (token !== playing) return;
  const rest = carry.slice(HAND_LIMIT);
  if (rest.length) await Promise.all(rest.map((m) => drop(m, 700)));
  drawArrows(root);
  await handTo(hand, ...home(), 600);
  if (token === playing) hand.hidden = true;
}

/** 動きを途中でやめる（全部消したとき等）。 */
export function stopMotion(hand: HTMLElement | null) {
  playing++;
  if (hand) hand.hidden = true;
}
