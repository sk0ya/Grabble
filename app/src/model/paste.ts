/**
 * 複数行の貼り付け。基本は1行ずつに分けて分類に回す。分けると意味がなくなるもの（コード・ログ）と、
 * 多すぎて分けても読めないものは、1つのメモのまま扱う。
 */
export interface Pasted {
  /** 分けたときの行。箇条書きの印や見出しの # は外す。 */
  lines: string[];
  /** まとめたときの1つのメモ（改行を含む）。 */
  whole: string;
  /** 初めに1つのメモとして入れるか。 */
  asOne: boolean;
}

/** これより多い行は、初めは分けない。 */
const MANY = 80;

const FENCE = /^\s*(```|~~~)/;
const RULE = /^\s*([-*_=])(\s*\1){2,}\s*$/;
const TABLE_RULE = /^\s*\|?(\s*:?-{2,}:?\s*\|)+\s*(:?-{2,}:?)?\s*$/;
const BULLET = /^(?:[-*+–]\s+|[・•●○■□◆◇▪◦‣]\s*|\(?\d{1,3}[.)]\s+|\d{1,3}[．）]\s*|[①-⑳]\s*)/;

/** コードやログの行に見えるか。 */
const CODE =
  /[;{}]\s*$|=>|^\s*(?:at \S+[(.]|File "|\/\/|\/\*|#include|import\s|using\s|from \S+ import|def\s|class\s|public\s|private\s|const\s|let\s|var\s|function\b|return\b|<\/?[a-z][^>]*>\s*$)|^\s*\[?\d{4}-\d\d-\d\d[T ]\d\d:\d\d|^\s*(?:PS [A-Z]:|\$ )/;

function clean(raw: string): string {
  let t = raw.trim().replace(/^(?:>\s?)+/, '').replace(/^#{1,6}\s+/, '');
  t = t.replace(BULLET, '').replace(/^\[[ xX]\]\s+/, '');
  if (/^\|.*\|$/.test(t)) t = t.slice(1, -1).split('|').map((c) => c.trim()).filter(Boolean).join(' | ');
  return t.replace(/\t+/g, ' ').trim();
}

/** 貼り付けた文字を読む。2行に満たなければ null（ふつうの入力として扱う）。 */
export function readPaste(raw: string): Pasted | null {
  const text = raw.replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+|\s+$/g, '');
  const rows = text.split('\n');
  if (rows.length < 2) return null;

  const lines: string[] = [];
  const plain: string[] = []; // コードブロックの外の行
  let block: string[] | null = null;
  const endBlock = () => {
    const body = block?.join('\n').replace(/^\n+|\s+$/g, '');
    if (body) lines.push(body); // コードブロックは分けずに1つ
    block = null;
  };
  for (const row of rows) {
    if (FENCE.test(row)) {
      if (block) endBlock();
      else block = [];
    } else if (block) block.push(row);
    else {
      if (row.trim()) plain.push(row);
      if (RULE.test(row) || TABLE_RULE.test(row)) continue;
      const t = clean(row);
      if (t) lines.push(t);
    }
  }
  endBlock();
  if (!lines.length) return null;
  const code = plain.filter((r) => CODE.test(r)).length;
  return { lines, whole: text, asOne: lines.length > MANY || (plain.length >= 2 && code * 2 >= plain.length) };
}
