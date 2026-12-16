import { disp, islandsOf, kids, textOf } from './query';
import type { GNode, State } from './types';

/** 整理結果を Markdown にする。Mindoodle にそのまま貼れる形（話題＝見出し、項目＝箇条書き）。 */
export function toMarkdown(s: State): string {
  if (!s.struct) return s.lines.map((l) => '- ' + l.text).join('\n') + '\n';
  let out = '';
  const lab = (n: GNode) => (n.q ? '? ' : '') + disp(s, n);
  for (const i of islandsOf(s.struct)) {
    const m = kids(i.nodes);
    out += `# ${i.title || 'メモ'}\n\n`;
    const bul = (n: GNode, d: number) => {
      out += `${'  '.repeat(d)}- ${lab(n)}\n`;
      for (const c of m.get(n.id) ?? []) bul(c, d + 1);
    };
    if (i.shape === 'flow') {
      for (const n of m.get('') ?? []) {
        out += `## ${lab(n)}\n\n`;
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
  const lz = s.struct.loose.map((id) => textOf(s, id)).filter(Boolean);
  if (lz.length) out += '# 未分類\n\n' + lz.map((t) => '- ' + t).join('\n') + '\n';
  return out.trim() + '\n';
}
