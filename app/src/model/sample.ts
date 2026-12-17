import { emptyUsage, type GNode, type State, type Struct } from './types';

/** 初めて開いたときのサンプル。開いた時点で「使っている途中」が見えるように。 */
export function sampleState(): State {
  const lines = [
    ['L1', 'WebView2 が重いのでは'],
    ['L2', 'ターミナルの履歴もでかい'],
    ['L3', '? どこまで減れば「軽い」と言えるのか'],
    ['L4', 'GC の設定で変わる？'],
    ['L5', '? 見えてないペインは寝かせていいのか'],
    ['L6', 'VS Code はどうしてる'],
    ['L7', 'LLMと会話するのが楽しい'],
    ['L8', 'AIの今後'],
    ['L9', '卵'],
  ].map(([id, text]) => ({ id, text }));
  const n = (id: string, label: string, parent: string | null, ls: string[], q = false) => ({
    id,
    label,
    parent,
    lines: ls,
    q,
  });
  return {
    sample: true,
    seq: 9,
    force: 'auto',
    lines,
    rules: [],
    usage: emptyUsage(),
    struct: {
      loose: ['L9'],
      islands: [
        {
          id: 'i1',
          title: 'メモリが重い件',
          shape: 'tree',
          edges: [],
          nodes: [
            n('n1', '疑わしいところ', null, []),
            n('n2', 'WebView2 が重い', 'n1', ['L1']),
            n('n3', 'ターミナルの履歴が大きい', 'n1', ['L2']),
            n('n4', 'GC の設定で変わるか', 'n1', ['L4'], true),
            n('n5', '決めること', null, []),
            n('n6', 'どこまで減れば「軽い」か', 'n5', ['L3'], true),
            n('n7', '見えていないペインを寝かせてよいか', 'n5', ['L5'], true),
            n('n8', '他の道具を見る', null, []),
            n('n9', 'VS Code のやり方', 'n8', ['L6']),
          ],
        },
        {
          id: 'i2',
          title: 'LLM',
          shape: 'tree',
          edges: [],
          nodes: [n('n10', 'LLMと会話するのが楽しい', null, ['L7']), n('n11', 'AIの今後', null, ['L8'])],
        },
      ],
    },
  };
}

export function freshState(prev?: State): State {
  return {
    sample: false,
    seq: prev?.seq ?? 0,
    force: prev?.force ?? 'auto',
    lines: [],
    rules: [],
    struct: null,
    usage: prev?.usage ?? emptyUsage(),
  };
}

const sampleIds = new Set(sampleState().lines.map((l) => l.id));

/** サンプルを残したまま、人が自分で書いた行か指示があるか。 */
export const hasOwn = (s: State) => s.rules.length > 0 || s.lines.some((l) => !sampleIds.has(l.id));

/** サンプルの行だけを抜く。人が書いた行・指示と、その行が入っている話題は残す。 */
export function dropSample(s: State): State {
  if (!s.sample) return s;
  if (!hasOwn(s)) return { ...freshState(s), seq: 0 };
  const lines = s.lines.filter((l) => !sampleIds.has(l.id));
  return { ...s, sample: false, lines, struct: lines.length && s.struct ? withoutSample(s.struct) : null };
}

function withoutSample(st: Struct): Struct {
  const own = (ls: string[]) => ls.filter((l) => !sampleIds.has(l));
  const loose = own(st.loose);
  const islands = st.islands.flatMap((i) => {
    const titled = own(i.lines ?? []);
    const by = new Map(i.nodes.map((n) => [n.id, n]));
    // サンプルの行だけの項目は消えるので、その下に人の行があれば1つ上へつなぎ直す
    const gone = (n: GNode) => n.lines.length > 0 && !own(n.lines).length;
    const up = (id: string | null): string | null => {
      const p = id === null ? undefined : by.get(id);
      return !p ? null : gone(p) ? up(p.parent) : p.id;
    };
    // 見出しだけの項目は、下に人の行が残るときだけ残す
    const keep = new Set<string>();
    for (const n of i.nodes)
      if (own(n.lines).length) for (let id: string | null = n.id; id && !keep.has(id); id = up(by.get(id)!.parent)) keep.add(id);
    if (!keep.size) {
      loose.push(...titled);
      return [];
    }
    return [
      {
        ...i,
        lines: titled,
        nodes: i.nodes.filter((n) => keep.has(n.id)).map((n) => ({ ...n, parent: up(n.parent), lines: own(n.lines) })),
        edges: i.edges.filter((e) => keep.has(e.from) && keep.has(e.to)),
      },
    ];
  });
  return { islands, loose };
}
