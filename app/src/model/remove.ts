import type { GNode, State, Struct } from './types';

/** 行を消す。 */
export function removeLines(s: State, ids: Iterable<string>): State {
  const removed = new Set(ids);
  const lines = s.lines.filter((l) => !removed.has(l.id));
  return { ...s, lines, struct: lines.length && s.struct ? withoutLines(s.struct, removed) : null };
}

/** 行を形から抜く。中身の無くなった項目・見出し・話題は消し、残る項目は1つ上へつなぎ直す。 */
export function withoutLines(st: Struct, removed: ReadonlySet<string>): Struct {
  const own = (ls: string[]) => ls.filter((l) => !removed.has(l));
  const loose = own(st.loose);
  const islands = st.islands.flatMap((i) => {
    const titled = own(i.lines ?? []);
    const by = new Map(i.nodes.map((n) => [n.id, n]));
    // 抜いた行だけの項目は消えるので、その下に残る行があれば1つ上へつなぎ直す
    const gone = (n: GNode) => n.lines.length > 0 && !own(n.lines).length;
    const up = (id: string | null): string | null => {
      const p = id === null ? undefined : by.get(id);
      return !p ? null : gone(p) ? up(p.parent) : p.id;
    };
    // 見出しだけの項目は、下に行が残るときだけ残す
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
