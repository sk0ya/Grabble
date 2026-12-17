import { brief, islandOfNode } from './query';
import { isQ, type GNode, type State, type Struct } from './types';

/** ドラッグの落とし先。 */
export type DropTarget =
  | { type: 'node'; id: string }
  | { type: 'island'; id: string }
  | { type: 'loose' }
  | { type: 'new' };

const numOf = (x: string) => Number(String(x).replace(/^\D+/, '')) || 0;

/** まだ使われていない次の id（話題は i、項目は n と数字）。 */
export function nextId(st: Struct, p: 'i' | 'n'): string {
  let m = 0;
  for (const i of st.islands) {
    if (p === 'i') m = Math.max(m, numOf(i.id));
    else for (const n of i.nodes) m = Math.max(m, numOf(n.id));
  }
  return p + (m + 1);
}

function subtree(nodes: GNode[], nid: string): Set<string> {
  const ids = new Set([nid]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const n of nodes)
      if (n.parent && ids.has(n.parent) && !ids.has(n.id)) {
        ids.add(n.id);
        grew = true;
      }
  }
  return ids;
}

/**
 * 項目を手で動かす。src は項目の id、未分類の行なら 'z' + 行の id。動かした項目（と子）は一緒に移り、
 * 動かした項目には pinned を付ける。動かせないとき（自分の子の下へ、など）は null。
 */
export function moveTo(s: State, src: string, tg: DropTarget): Struct | null {
  if (!s.struct) return null;
  const st: Struct = structuredClone(s.struct);
  const textOf = (id: string) => s.lines.find((l) => l.id === id)?.text ?? '';
  let moved: GNode[];
  if (src.startsWith('z')) {
    const lid = src.slice(1);
    if (tg.type === 'loose') return null;
    st.loose = st.loose.filter((x) => x !== lid);
    moved = [{ id: nextId(st, 'n'), label: brief(textOf(lid)), parent: null, lines: [lid], q: isQ(textOf(lid)) }];
  } else {
    const a = islandOfNode(st, src);
    if (!a) return null;
    const ids = subtree(a.nodes, src);
    const root = a.nodes.find((n) => n.id === src)!;
    if (tg.type === 'node' && (ids.has(tg.id) || root.parent === tg.id)) return null;
    if (tg.type === 'island' && tg.id === a.id && !root.parent) return null;
    moved = [root, ...a.nodes.filter((n) => ids.has(n.id) && n.id !== src)];
    a.nodes = a.nodes.filter((n) => !ids.has(n.id));
    a.edges = a.edges.filter((e) => !ids.has(e.from) && !ids.has(e.to));
    if (!a.nodes.length) {
      st.islands = st.islands.filter((i) => i !== a);
      st.loose.push(...(a.lines ?? [])); // 話題が無くなるので、題だった行は未分類へ
    }
  }
  const root = moved[0];
  root.pinned = true;
  const b =
    tg.type === 'node'
      ? islandOfNode(st, tg.id)
      : tg.type === 'island'
        ? st.islands.find((i) => i.id === tg.id)
        : undefined;
  if (tg.type === 'loose') {
    for (const n of moved) for (const l of n.lines) if (!st.loose.includes(l)) st.loose.push(l);
  } else if (!b) {
    root.parent = null;
    st.islands.push({ id: nextId(st, 'i'), title: root.label.slice(0, 15), shape: 'tree', nodes: moved, edges: [] });
  } else {
    root.parent = tg.type === 'node' ? tg.id : null;
    b.nodes.push(...moved);
  }
  return st;
}
