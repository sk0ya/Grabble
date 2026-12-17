import { lineHome, islandsOf } from './query';
import type { Edge, GNode, Island, State, Struct } from './types';

/** 整理の頼み方。前回の形を渡して「最小限だけ変える」よう頼むのが、形を暴れさせない要。 */
export function organizePrompt(s: State, rethink: boolean): string {
  const prev = s.struct ? JSON.stringify(compactStruct(s.struct)) : 'なし';
  const force = {
    auto: 'おまかせ（島ごとに中身から決める）',
    tree: 'すべての島を tree に固定',
    flow: 'すべての島を flow に固定',
  }[s.force];
  const rules = s.rules.length ? s.rules.map((r) => '- ' + r.text).join('\n') : 'なし';
  return `あなたは思考整理の係です。人が思いつくまま1行ずつ打ったメモを、その場で形に整えます。人は何も考えずに打つので、話題は途中で移っていきます。

人の指摘（いちばん優先する。前回の形や下の規則より優先し、守るためなら組み替えてよい）:
${rules}

島と置き場:
- 話題ごとに「島」を作る。1つの島は1つの話題で、題（title、15字以内）を持つ。
- 新しい行は、既存の島の話題にはっきり関係するときだけその島に入れる。関係が薄いのに無理に入れない。迷ったら入れない。
- どの島にも関係しない行は、関係する行が他にもう1つ以上あれば新しい島を立てる。仲間がいない単発の行は loose（未分類）に置く。
- loose の行に仲間の行が来たら、両方を新しい島（または関係する既存の島）へ移す。
- loose が5行以上たまったら、広い括り（生活、娯楽、など）でまとめられる2行以上は島にしてよい。
- 島が2行ずつのように細かく割れすぎたら、同じ関心から出ている島はまとめる。
- 島の題は中身が変わったときだけ直す。
- 島の題をそのまま繰り返すだけの最上位ノード（題「日本語の分類方法」に対して「日本語」など）は作らない。題が話題を表すので、中身を直接並べる。その行は中身のノードのどれかに入れるか、ラベルを中身に合わせる。

島の中の形:
- 形は2種類。"tree" は並ぶ・分類する・分解するもの（マインドマップのような階層）。"flow" は順番・因果・流れがあるもの（箱と矢印）。島ごとに選ぶ。形の指定があればそれに従う。
- 前回の形があるときは、それを最小限だけ変えて新しい行を足す。既存の島とノードの id は必ずそのまま使い、ラベルや親を変えるのは明らかに良くなるときか、人の指摘があるときだけ。
- 行のあるノードは、画面では打った文がそのまま出る（label は短い要約でよい）。まとめの見出しノード（lines が空）は label が見出しになる。足してよいが、増やしすぎない。
- 問い（? で始まる行、または疑問・未決の内容）のノードは q を true にする。
- pinned が true のノードは、人が手で置いた場所。その島と親を変えず、pinned: true のまま返す。
- flow のとき edges に矢印（from から to へ、同じ島の中だけ）を入れる。label は短い動詞か空文字。上位の箱（parent が null）が流れの1段で、その中の項目は parent でぶら下げる。tree のとき edges は空。

全体:
- すべての行を、どれか1つのノードの lines か loose にちょうど1回入れる。消えた行は外す。
- 新しい島の id は "i" と数字、新しいノードの id は "n" と数字で、全体で既存と重ならないもの。

出力は次の形の JSON だけ（parent・q・pinned・edges は要るときだけ書く）:
{"islands":[{"id":"i1","title":"…","shape":"tree か flow","nodes":[{"id":"n1","label":"…","lines":["L1"]},{"id":"n2","label":"…","parent":"n1","lines":["L2"],"q":true}],"edges":[{"from":"n1","to":"n2","label":""}]}],"loose":["L9"]}

${rethink ? '今回は「全体の見直し」を頼まれています。前回の形は参考にとどめ、置き場所が間違っている行は正しい島へ移し、島の分け方や題も直してよい。続いている部分の id はできるだけそのまま使う。\n' : ''}形の指定: ${force}
前回の形: ${prev}
行:
${s.lines.map((l) => `${l.id}: ${l.text}`).join('\n')}`;
}

/**
 * 前回の形を Claude に渡す短い形：既定の値（parent が null・lines が空・q と pinned が false・edges が空）のキーを省く。
 * 返事も同じ省いた形で頼む（cleanStruct は省かれたキーを既定として読む）。
 */
export function compactStruct(st: Struct): unknown {
  return {
    islands: st.islands.map((i) => ({
      id: i.id,
      title: i.title,
      shape: i.shape,
      nodes: i.nodes.map((n) => ({
        id: n.id,
        label: n.label,
        ...(n.parent ? { parent: n.parent } : {}),
        ...(n.lines.length ? { lines: n.lines } : {}),
        ...(n.q ? { q: true } : {}),
        ...(n.pinned ? { pinned: true } : {}),
      })),
      ...(i.edges.length ? { edges: i.edges } : {}),
    })),
    ...(st.loose.length ? { loose: st.loose } : {}),
  };
}

/** 振り返りの頼み方：中身の答えではなく「考え方の様子」を返してもらう。 */
export function reflectPrompt(s: State): string {
  const home = lineHome(s.struct);
  const by = new Map(islandsOf(s.struct).map((i) => [i.id, i]));
  const seq = s.lines
    .map((l, k) => {
      const h = home.get(l.id);
      const where = h === '~' ? '未分類' : (h && by.get(h)?.title) || '未整理';
      return `${k + 1}. ${l.text}（${where}）`;
    })
    .join('\n');
  return `以下は、人が思いつくまま入力した行（入力順）と、それぞれが分類された話題です（未分類は、まだどの話題にも入っていない行）。返事では「島」という言葉を使わず「話題」と書いてください。この人のメタ認知を助けるために、メモの中身の答えではなく「考え方の様子」を短く返してください。

- どの話題に多く行を使ったか、どこから何へ移ったか
- 何度も戻ってくる話題や、問いのまま放ってあるもの
- 避けているように見えること、まだ形になっていないこと
- 最後に、次に考えるとよい問いを1つ

箇条書きで全体5行以内。断定せず「〜に見えます」のように。前置きや見出しは書かない。

${seq}${s.rules.length ? `\n\n整理への指示:\n${s.rules.map((r) => r.text).join('\n')}` : ''}`;
}

/** 返事から JSON を取り出す（前後に文や ``` が付いていても読む）。 */
export function parseJson(t: unknown): unknown {
  if (t && typeof t === 'object') return t;
  const s = String(t ?? '');
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b < a) return null;
  try {
    return JSON.parse(s.slice(a, b + 1));
  } catch {
    return null;
  }
}

/** Claude の返事を検査して、画面に出せる形にする。壊れた参照・重複・循環は捨てるか直す。 */
export function cleanStruct(v: unknown, s: State): Struct | null {
  const o = v as { islands?: unknown; loose?: unknown } | null;
  if (!o || !Array.isArray(o.islands)) return null;
  const lineIds = new Set(s.lines.map((l) => l.id));
  const textOf = (id: string) => s.lines.find((l) => l.id === id)?.text ?? '';
  const used = new Set<string>();
  const nids = new Set<string>();
  const iids = new Set<string>();
  const out: Island[] = [];
  for (const raw of o.islands as Record<string, unknown>[]) {
    if (!raw || raw.id == null || !Array.isArray(raw.nodes)) continue;
    const iid = String(raw.id);
    if (iids.has(iid)) continue;
    iids.add(iid);
    const nodes: GNode[] = [];
    for (const n of raw.nodes as Record<string, unknown>[]) {
      if (!n || n.id == null) continue;
      const id = String(n.id);
      if (nids.has(id)) continue;
      nids.add(id);
      const ls = (Array.isArray(n.lines) ? n.lines : [])
        .map(String)
        .filter((x) => lineIds.has(x) && !used.has(x));
      ls.forEach((x) => used.add(x));
      nodes.push({
        id,
        label: String(n.label ?? '').slice(0, 200),
        parent: n.parent == null || n.parent === '' ? null : String(n.parent),
        lines: ls,
        q: !!n.q,
        pinned: !!n.pinned,
      });
    }
    const by = new Map(nodes.map((n) => [n.id, n]));
    for (const n of nodes) {
      if (n.parent && !by.has(n.parent)) n.parent = null;
      let p = n.parent;
      let k = 0;
      while (p && k++ <= nodes.length) {
        if (p === n.id) {
          n.parent = null;
          break;
        }
        p = by.get(p)?.parent ?? null;
      }
      if (!n.label) n.label = textOf(n.lines[0]) || '（無題）';
    }
    if (!nodes.length) continue;
    const edges: Edge[] = (Array.isArray(raw.edges) ? (raw.edges as Record<string, unknown>[]) : [])
      .filter((e) => e && by.has(String(e.from)) && by.has(String(e.to)))
      .map((e) => ({ from: String(e.from), to: String(e.to), label: String(e.label ?? '').slice(0, 40) }));
    const shape = s.force !== 'auto' ? s.force : raw.shape === 'flow' ? 'flow' : 'tree';
    out.push({ id: iid, title: String(raw.title ?? '').slice(0, 80), shape, nodes, edges });
  }
  const loose = (Array.isArray(o.loose) ? o.loose : [])
    .map(String)
    .filter((x) => lineIds.has(x) && !used.has(x));
  return { islands: out, loose: [...new Set(loose)] };
}
