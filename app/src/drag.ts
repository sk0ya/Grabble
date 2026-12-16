/**
 * 項目を手で動かすドラッグ。ブラウザ標準のドラッグ＆ドロップは埋め込み先によって効かないことがある
 * （claude.ai の枠で効かなかった）ので、ポインターの押す・動かす・離すを自分で追う。
 *
 * 動かせる要素は data-drag（項目の id、未分類の行は 'z' + 行の id）を持つ。落とし先は
 * 別の項目（その下へ）・話題の題や話題の空き（その話題の一番上へ）・未分類・「新しい話題」の帯。
 */
import type { DropTarget } from './model/move';

export interface DragOptions {
  /** ドラッグを受け付ける範囲（地図と未分類）。 */
  area: HTMLElement;
  /** 「ここにドロップすると新しい話題になります」の帯。ドラッグ中だけ、地図に割り込まずに重ねて出す。 */
  newZone: HTMLElement;
  /** 帯を重ねる場所（落とし先の無い、上のボタンの並び）。 */
  zoneAnchor: () => HTMLElement | null;
  enabled: () => boolean;
  onDrop: (key: string, target: DropTarget) => void;
}

function targetAt(el: Element | null, area: HTMLElement, zone: HTMLElement): { el: HTMLElement; tg: DropTarget } | null {
  if (!el) return null;
  if (zone.contains(el)) return { el: zone, tg: { type: 'new' } };
  if (!area.contains(el)) return null;
  const d = el.closest<HTMLElement>('[data-drag]');
  if (d && !d.dataset.drag!.startsWith('z')) return { el: d, tg: { type: 'node', id: d.dataset.drag! } };
  const ti = el.closest<HTMLElement>('[data-islt]');
  if (ti) return { el: ti, tg: { type: 'island', id: ti.dataset.islt! } };
  const lz = el.closest<HTMLElement>('[data-loose]');
  if (lz) return { el: lz, tg: { type: 'loose' } };
  const isl = el.closest<HTMLElement>('.island');
  const t2 = isl?.querySelector<HTMLElement>('[data-islt]');
  if (t2) return { el: t2, tg: { type: 'island', id: t2.dataset.islt! } };
  return null;
}

/** ドラッグを仕掛ける。外すときは返り値を呼ぶ。 */
export function attachDrag(o: DragOptions): () => void {
  let pd: { el: HTMLElement; key: string; x: number; y: number; on: boolean; id: number } | null = null;
  let ghost: HTMLElement | null = null;
  let over: HTMLElement | null = null;
  let edge: ReturnType<typeof setInterval> | undefined;
  let suppressClick = false;

  const setOver = (el: HTMLElement | null) => {
    if (over === el) return;
    over?.classList.remove('over');
    over = el;
    el?.classList.add('over');
  };
  const edgeScroll = (y: number) => {
    clearInterval(edge);
    const c = o.area.getBoundingClientRect();
    const v = y < c.top + 40 && y > c.top ? -12 : y > c.bottom - 40 ? 12 : 0;
    if (v) edge = setInterval(() => (o.area.scrollTop += v), 16);
  };

  const down = (e: PointerEvent) => {
    if (e.button !== 0 || !o.enabled()) return;
    const d = (e.target as Element).closest<HTMLElement>('[data-drag]');
    if (!d) return;
    pd = { el: d, key: d.dataset.drag!, x: e.clientX, y: e.clientY, on: false, id: e.pointerId };
  };
  const move = (e: PointerEvent) => {
    if (!pd || e.pointerId !== pd.id) return;
    if (!pd.on) {
      if (Math.abs(e.clientX - pd.x) + Math.abs(e.clientY - pd.y) < 6) return;
      pd.on = true;
      document.body.classList.add('dragging');
      pd.el.classList.add('lifted');
      const c = o.area.getBoundingClientRect();
      const a = o.zoneAnchor()?.getBoundingClientRect();
      Object.assign(o.newZone.style, { left: c.left + 'px', width: c.width + 'px', top: Math.max((a?.top ?? c.top) + 6, 0) + 'px' });
      o.newZone.hidden = false;
      ghost = document.createElement('div');
      ghost.className = 'ghost';
      ghost.textContent = (pd.el.querySelector('b') ?? pd.el).textContent;
      document.body.appendChild(ghost);
    }
    e.preventDefault();
    ghost!.style.transform = `translate(${e.clientX + 12}px,${e.clientY + 10}px)`;
    const r = targetAt(document.elementFromPoint(e.clientX, e.clientY), o.area, o.newZone);
    setOver(r && r.el !== pd.el ? r.el : null);
    edgeScroll(e.clientY);
  };
  const finish = (e: PointerEvent) => {
    if (!pd) return;
    const p = pd;
    pd = null;
    clearInterval(edge);
    if (!p.on) return;
    suppressClick = true;
    setTimeout(() => (suppressClick = false), 0);
    const r = e.type === 'pointerup' ? targetAt(document.elementFromPoint(e.clientX, e.clientY), o.area, o.newZone) : null;
    ghost?.remove();
    ghost = null;
    document.body.classList.remove('dragging');
    p.el.classList.remove('lifted');
    setOver(null);
    o.newZone.hidden = true;
    if (r && r.el !== p.el) o.onDrop(p.key, r.tg);
  };
  const click = (e: MouseEvent) => {
    if (suppressClick) {
      e.stopPropagation();
      e.preventDefault();
    }
  };

  o.area.addEventListener('pointerdown', down);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
  o.area.addEventListener('click', click, true);
  return () => {
    o.area.removeEventListener('pointerdown', down);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
    o.area.removeEventListener('click', click, true);
  };
}
