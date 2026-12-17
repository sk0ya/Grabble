import { isQ, type GNode, type Island, type State, type Struct } from './types';

export const islandsOf = (st: Struct | null) => st?.islands ?? [];
export const allNodes = (st: Struct | null) => islandsOf(st).flatMap((i) => i.nodes);
export const textOf = (s: State, id: string) => s.lines.find((l) => l.id === id)?.text ?? '';

/** 1行に収めた文。改行を含むメモ（貼り付けたコードなど）は、はじめの行と残りの行数で表す。 */
export function brief(text: string): string {
  const rows = text.split('\n').filter((r) => r.trim());
  return rows.length > 1 ? `${rows[0].trim()}（ほか ${rows.length - 1} 行）` : text;
}

/** 置き場所が決まっている行（どこかの項目か未分類にある行）。 */
export function placed(st: Struct | null): Set<string> {
  const p = new Set(st?.loose ?? []);
  for (const i of islandsOf(st)) for (const l of i.lines ?? []) p.add(l);
  for (const n of allNodes(st)) for (const l of n.lines) p.add(l);
  return p;
}

/** 行 → 入っている話題の id（未分類は '~'）。 */
export function lineHome(st: Struct | null): Map<string, string> {
  const m = new Map<string, string>();
  for (const i of islandsOf(st)) {
    for (const l of i.lines ?? []) m.set(l, i.id);
    for (const n of i.nodes) for (const l of n.lines) m.set(l, i.id);
  }
  for (const l of st?.loose ?? []) m.set(l, '~');
  return m;
}

/** 画面に出す文。行のある項目は行の文そのまま（問いの ? は印で出すので外す）、見出しは label。 */
export function disp(s: State, n: GNode): string {
  if (!n.lines.length) return n.label;
  return n.lines
    .map((id) => brief(textOf(s, id)))
    .filter(Boolean)
    .map((t) => (n.q ? t.replace(/^[?？]\s*/, '') : t))
    .join(' ／ ');
}

export function kids(nodes: GNode[]): Map<string, GNode[]> {
  const m = new Map<string, GNode[]>();
  for (const n of nodes) {
    const k = n.parent ?? '';
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(n);
  }
  return m;
}

/** 未解決の問い：問いの項目と、どの問いの項目にも入っていない ? の行。 */
export function questions(s: State): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const ns = allNodes(s.struct);
  for (const n of ns) {
    const t = disp(s, n);
    if (n.q && !seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  const inQ = new Set(ns.filter((n) => n.q).flatMap((n) => n.lines));
  for (const l of s.lines) {
    if (!isQ(l.text) || inQ.has(l.id)) continue;
    const t = l.text.trim().replace(/^[?？]\s*/, '');
    if (!seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

export interface TrailStep {
  /** 話題の id。未分類は '~'。 */
  home: string;
  count: number;
  label: string;
}

/** 話題の移り変わり：行を入力順にたどり、同じ話題が続くところはまとめる。 */
export function trail(s: State): TrailStep[] {
  const home = lineHome(s.struct);
  const by = new Map(islandsOf(s.struct).map((i) => [i.id, i]));
  const steps: (TrailStep & { words: string[] })[] = [];
  for (const l of s.lines) {
    const h = home.get(l.id);
    if (!h) continue;
    const last = steps[steps.length - 1];
    if (last && last.home === h) {
      last.count++;
      if (h === '~') last.words.push(brief(l.text));
      continue;
    }
    steps.push({ home: h, count: 1, label: '', words: h === '~' ? [brief(l.text)] : [] });
  }
  return steps.map(({ words, ...st }) => ({
    ...st,
    label: st.home === '~' ? words.join('・') : (by.get(st.home)?.title ?? ''),
  }));
}

/** 項目の置き場所（話題/親）。手で運ぶのは、これが前の整理と変わった項目だけ。 */
export function locations(st: Struct | null): Map<string, string> {
  const m = new Map<string, string>();
  for (const i of islandsOf(st)) for (const n of i.nodes) m.set(n.id, `${i.id}/${n.parent ?? ''}`);
  for (const i of islandsOf(st)) for (const l of i.lines ?? []) m.set('t' + l, `${i.id}/`);
  for (const l of st?.loose ?? []) m.set('z' + l, '~');
  return m;
}

export const idsOf = (st: Struct | null) =>
  new Set([...islandsOf(st).map((i) => i.id), ...allNodes(st).map((n) => n.id)]);

export const islandOfNode = (st: Struct, nid: string): Island | undefined =>
  st.islands.find((i) => i.nodes.some((n) => n.id === nid));
