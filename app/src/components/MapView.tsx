import type { ReactNode } from 'react';
import { brief, disp, kids, textOf } from '../model/query';
import type { GNode, Island, State } from '../model/types';

interface Props {
  state: State;
  /** 前の整理に居た id。居なかったもの（新しく来たもの）を光らせる。 */
  prevIds: Set<string>;
}

const isNewOf = (prevIds: Set<string>) => (id: string) => prevIds.size > 0 && !prevIds.has(id);

/** マウスを載せたときだけ出す文：改行を含むメモはその全文、ほかは Claude の短い要約。 */
function tip(s: State, n: GNode): string | undefined {
  const long = n.lines.map((id) => textOf(s, id)).filter((t) => t.includes('\n'));
  if (long.length) return long.join('\n\n');
  return n.lines.length && n.label && n.label !== disp(s, n) ? n.label : undefined;
}

function Tree({ s, isl, isNew }: { s: State; isl: Island; isNew: (id: string) => boolean }) {
  const m = kids(isl.nodes);
  const li = (n: GNode) => {
    const c = m.get(n.id) ?? [];
    return (
      <li key={n.id}>
        <span
          className={`node${n.q ? ' q' : ''}${isNew(n.id) ? ' new' : ''}`}
          data-n={n.id}
          data-drag={n.id}
          data-src={n.lines[0] ?? ''}
          data-pick={n.id}
          tabIndex={0}
          role="button"
          title={tip(s, n)}
        >
          {disp(s, n)}
        </span>
        {c.length > 0 && <ul>{c.map(li)}</ul>}
      </li>
    );
  };
  return (
    <div className="tree">
      <ul>{(m.get('') ?? []).map(li)}</ul>
    </div>
  );
}

function Flow({ s, isl, isNew }: { s: State; isl: Island; isNew: (id: string) => boolean }) {
  const m = kids(isl.nodes);
  const top = m.get('') ?? [];
  const by = new Map(isl.nodes.map((n) => [n.id, n]));
  const topOf = (id: string) => {
    let n = by.get(id);
    let k = 0;
    while (n?.parent && k++ < isl.nodes.length) n = by.get(n.parent);
    return n?.id;
  };
  // 矢印は上位の箱どうしに畳む
  const edges: { a: string; b: string; label: string }[] = [];
  const seen = new Set<string>();
  for (const e of isl.edges) {
    const a = topOf(e.from);
    const b = topOf(e.to);
    if (!a || !b || a === b || seen.has(a + '>' + b)) continue;
    seen.add(a + '>' + b);
    edges.push({ a, b, label: e.label });
  }
  // 段：矢印の元から先へ、いちばん長い道のりで並べる
  const layer = new Map(top.map((n) => [n.id, 0]));
  for (let i = 0; i < top.length; i++)
    for (const e of edges) {
      const v = layer.get(e.a)! + 1;
      if (v < top.length && layer.get(e.b)! < v) layer.set(e.b, v);
    }
  const cols: GNode[][] = [];
  for (const n of top) (cols[layer.get(n.id)!] ??= []).push(n);
  const sub = (n: GNode): ReactNode => {
    const c = m.get(n.id) ?? [];
    return c.length ? (
      <ul>
        {c.map((x) => (
          <li
            key={x.id}
            className={`${x.q ? 'q' : ''}${isNew(x.id) ? ' new' : ''}`}
            data-drag={x.id}
            data-pick={x.id}
            title={tip(s, x)}
          >
            {disp(s, x)}
            {sub(x)}
          </li>
        ))}
      </ul>
    ) : null;
  };
  return (
    <div className="fw">
      <div className="flow" data-edges={JSON.stringify(edges)}>
        {cols.filter(Boolean).map((c, k) => (
          <div className="col" key={k}>
            {c.map((n) => (
              <div
                key={n.id}
                className={`box${isNew(n.id) ? ' new' : ''}`}
                data-n={n.id}
                data-drag={n.id}
                data-src={n.lines[0] ?? ''}
                data-pick={n.id}
                tabIndex={0}
                role="button"
              >
                <b className={n.q ? 'q' : ''} title={tip(s, n)}>
                  {disp(s, n)}
                </b>
                {sub(n)}
              </div>
            ))}
          </div>
        ))}
        <svg className="arrows" aria-hidden="true" />
      </div>
    </div>
  );
}

export function MapView({ state: s, prevIds }: Props) {
  const isNew = isNewOf(prevIds);
  if (!s.struct)
    return (
      <p className="empty">
        {s.lines.length ? '入力が止まると、ここに整理結果が表示されます。' : '下の欄に入力すると、ここに整理結果が表示されます。'}
      </p>
    );
  const loose = s.struct.loose.filter((id) => textOf(s, id));
  return (
    <>
      <div className="map">
        {s.struct.islands.map((i) => (
          <article key={i.id} className={`island${i.shape === 'flow' ? ' fl' : ''}${isNew(i.id) ? ' new' : ''}`} id={`isl-${i.id}`}>
            <div className="title" data-islt={i.id}>
              {i.title || 'メモ'}
              {/* 題にまとまった行。ふだんは見えず、おばけが題まで運んでくる間だけ見える */}
              {i.lines?.map((l) => (
                <span key={l} className="tline" data-n={'t' + l} data-src={l} aria-hidden="true">
                  {brief(textOf(s, l))}
                </span>
              ))}
              <small>{i.shape === 'flow' ? 'フロー図' : 'ツリー'}</small>
            </div>
            {i.shape === 'flow' ? <Flow s={s} isl={i} isNew={isNew} /> : <Tree s={s} isl={i} isNew={isNew} />}
          </article>
        ))}
        {!s.struct.islands.length && <p className="empty">まだ話題はありません。</p>}
      </div>
      {loose.length > 0 && (
        <div className="loose" data-loose id="loose">
          <h2>未分類（関連する行が増えると、話題としてまとまります）</h2>
          <div>
            {loose.map((id) => (
              <span key={id} data-n={'z' + id} data-drag={'z' + id} data-src={id} data-pickline={id} tabIndex={0} role="button" title={textOf(s, id).includes('\n') ? textOf(s, id) : undefined}>
                {brief(textOf(s, id))}
              </span>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
