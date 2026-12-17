import { brief, disp, islandsOf, kids, textOf } from './query';
import type { GNode, State } from './types';

/** 整理結果を Markdown にする。Mindoodle にそのまま貼れる形（話題＝見出し、項目＝箇条書き）。 */
export function toMarkdown(s: State): string {
  /** 改行を含むメモの全文。箇条書きの下にコードブロックで続ける。 */
  const full = (ids: string[], pad: string) =>
    ids
      .map((id) => textOf(s, id))
      .filter((t) => t.includes('\n'))
      .map((t) => {
        const fence = t.includes('```') ? '~~~~' : '```';
        return [fence, ...t.split('\n'), fence].map((r) => pad + r + '\n').join('');
      })
      .join('');
  const item = (id: string) => `- ${brief(textOf(s, id))}\n${full([id], '  ')}`;
  if (!s.struct) return s.lines.map((l) => item(l.id)).join('') || '\n';
  let out = '';
  const lab = (n: GNode) => (n.q ? '? ' : '') + disp(s, n);
  for (const i of islandsOf(s.struct)) {
    const m = kids(i.nodes);
    out += `# ${i.title || 'メモ'}\n\n`;
    const bul = (n: GNode, d: number) => {
      out += `${'  '.repeat(d)}- ${lab(n)}\n` + full(n.lines, '  '.repeat(d + 1));
      for (const c of m.get(n.id) ?? []) bul(c, d + 1);
    };
    if (i.shape === 'flow') {
      for (const n of m.get('') ?? []) {
        out += `## ${lab(n)}\n\n` + full(n.lines, '');
        for (const c of m.get(n.id) ?? []) bul(c, 0);
        out += '\n';
      }
      const by = new Map(i.nodes.map((n) => [n.id, n]));
      if (i.edges.length) {
        out += '## つながり\n\n';
        for (const e of i.edges)
          out += `- ${disp(s, by.get(e.from)!)} → ${disp(s, by.get(e.to)!)}${e.label ? `（${e.label}）` : ''}\n`;
      }
    } else for (const n of m.get('') ?? []) bul(n, 0);
    out += '\n';
  }
  const lz = s.struct.loose.filter((id) => textOf(s, id));
  if (lz.length) out += '# 未分類\n\n' + lz.map(item).join('');
  return out.trim() + '\n';
}
