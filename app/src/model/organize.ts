import { nextId } from './move';
import { brief, lineHome, islandsOf, placed } from './query';
import { isQ, type Edge, type GNode, type Island, type State, type Struct } from './types';

/**
 * 返事の形。前回の形があるふだんの整理は、変える操作だけを返してもらう（ops）。木を丸ごと返す（full）のは、
 * 最初の1回と「全体を整理し直す」のときだけ。丸ごとだと出力が木の大きさに比例し、行が増えるほど高く遅くなる。
 */
export const organizeMode = (s: State, rethink: boolean): 'ops' | 'full' => (s.struct && !rethink ? 'ops' : 'full');

/** Claude への頼み。system は毎回ほぼ同じ指示文（ホストが system prompt に分けて渡し、キャッシュから読まれる）、
 *  prompt は毎回変わる部分（次の id・前回の形・行）。分けないと、末尾の行が毎回違うせいでキャッシュが一度も効かない。 */
export interface ClaudeAsk {
  system: string;
  prompt: string;
}

/** Claude に渡す行の文。改行を含むメモは1行に直し、長いものは頭だけ渡す（置き場所を決めるにはそれで足りる）。 */
const LONG = 600;
function forClaude(text: string): string {
  const t = text.replace(/\s*\n\s*/g, ' ⏎ ');
  return t.length > LONG ? t.slice(0, LONG) + '…（続きは省略）' : t;
}

/** 整理の頼み方。前回の形を渡して「最小限だけ変える」よう頼むのが、形を暴れさせない要。 */
export function organizePrompt(s: State, rethink: boolean): ClaudeAsk {
  const ops = organizeMode(s, rethink) === 'ops';
  const prev = s.struct ? JSON.stringify(compactStruct(s.struct)) : 'なし';
  const force = {
    auto: 'おまかせ（島ごとに中身から決める）',
    tree: 'すべての島を tree に固定',
    flow: 'すべての島を flow に固定',
  }[s.force];
  const rules = s.rules.length ? s.rules.map((r) => '- ' + r.text).join('\n') : 'なし';
  const system = `あなたは思考整理の係です。人が思いつくまま1行ずつ打ったメモを、その場で形に整えます。人は何も考えずに打つので、話題は途中で移っていきます。

人の指摘（いちばん優先する。前回の形や下の規則より優先し、守るためなら組み替えてよい）:
${rules}

島と置き場:
- 話題ごとに「島」を作る。1つの島は1つの話題で、題（title、15字以内）を持つ。
- 新しい行は、既存の島の中身と同じ話題か、同じ種類の仲間なら、その島に入れる。見比べるのは題ではなく中身の行。関係が薄いのに無理に入れない。
- 題は、今ある行に付けた仮の名前。中身の仲間なのに今の題では狭すぎる行が来たら、未分類にせず、題を一段広い言葉に直してその島に入れる。loose の行や別の島も、題を一段広げれば同じ種類として並ぶなら一緒にする。
  例：題「日本語と国語」（日本語・国語）に「数学」→ 題を「教科」に直して入れる。題「犬」（柴犬・プードル）に「三毛猫」→ 題を「ペット」に直して入れる。
- 広げてよいのは、並べた行がどれも「その題の一種」と自然に言えるときだけ。用事・困りごと・感想のような文を、「生活」「やること」「その他」のような何でも入る題で束ねない。
- 題は「○○と○○」のように行をつないだものにせず、まとめて呼ぶ言葉にする。
- どの島にも関係しない行は、関係する行が他にもう1つ以上あれば新しい島を立てる。仲間がいない単発の行は loose（未分類）に置く。
- loose の行に仲間の行が来たら、両方を新しい島（または関係する既存の島）へ移す。
- loose が5行以上たまったら、広い括り（生活、娯楽、など）でまとめられる2行以上は島にしてよい。
- 島が2行ずつのように細かく割れすぎたら、同じ関心から出ている島はまとめる。
- 島の題は、中身に合わなくなったときだけ直す。
- 島の題をそのまま繰り返すだけの最上位ノード（題「日本語の分類方法」に対して「日本語」など）は作らない。題が話題を表すので、中身を直接並べる。
- 題と同じ言葉だけの行（題「スポーツ」に対する行「スポーツ」）は、題そのものなので島の lines に入れる。ノードにも loose にもしない。

島の中の形:
- 形は2種類。"tree" は並ぶ・分類する・分解するもの（マインドマップのような階層）。"flow" は順番・因果・流れがあるもの（箱と矢印）。島ごとに選ぶ。形の指定があればそれに従う。
- 前回の形があるときは、それを最小限だけ変えて新しい行を足す。既存の島とノードの id は必ずそのまま使い（題を広げるときも、新しい島を作らず今の島の題を直す）、ラベルや親を変えるのは明らかに良くなるときか、人の指摘があるときだけ。
- 行を表すノードには、必ず lines にその行の id を書く。行のあるノードは、画面では打った文がそのまま出る（label は短い要約でよい）。まとめの見出しノード（lines が空）は label が見出しになる。足してよいが、増やしすぎない。
- 文の中の ⏎ は、ひとまとまりで貼り付けられたメモの改行。分けずに1行として扱い、label には何のメモかを短く書く。
- 問い（? で始まる行、または疑問・未決の内容）のノードは q を true にする。
- pinned が true のノードは、人が手で置いた場所。その島と親を変えず${ops ? '、中の行も動かさない' : '、pinned: true のまま返す'}。
- flow のとき edges に矢印（from から to へ、同じ島の中だけ）を入れる。label は短い動詞か空文字。上位の箱（parent が null）が流れの1段で、その中の項目は parent でぶら下げる。tree のとき edges は空。

${ops ? OPS_SPEC : FULL_SPEC}`;
  const st = s.struct;
  const ids = ops && st ? `新しい島の id は ${nextId(st, 'i')} から、新しいノードの id は ${nextId(st, 'n')}・n${Number(nextId(st, 'n').slice(1)) + 1}… と順に使う。\n` : '';
  const prompt = `${ids}${rethink ? '今回は「全体の見直し」を頼まれています。前回の形は参考にとどめ、置き場所が間違っている行は正しい島へ移し、島の分け方や題も直してよい。続いている部分の id はできるだけそのまま使う。\n' : ''}形の指定: ${force}
前回の形: ${prev}
行:
${s.lines.map((l) => `${l.id}: ${forClaude(l.text)}`).join('\n')}`;
  return { system, prompt };
}

const FULL_SPEC = `全体:
- すべての行を、どれか1つのノードの lines か、島の lines（題と同じ言葉の行だけ）か、loose にちょうど1回入れる。消えた行は外す。
- 新しい島の id は "i" と数字、新しいノードの id は "n" と数字で、全体で既存と重ならないもの。

出力は次の形の JSON だけ（ノードの lines は必ず書く。parent・q・pinned・edges と、題の行を表す島の lines は要るときだけ）:
{"islands":[{"id":"i1","title":"…","shape":"tree か flow","nodes":[{"id":"n1","label":"…","lines":["L1"]},{"id":"n2","label":"…","parent":"n1","lines":["L2"],"q":true}],"edges":[{"from":"n1","to":"n2","label":""}]}],"loose":["L9"]}`;

/** 差分で返してもらうときの返事の形。新しい id はこちらで決めて本文で渡す（任せると既存の id と重ねることがある）。
 *  ここは毎回同じ文にする（system prompt としてキャッシュから読まれるように）。 */
const OPS_SPEC = `出力は、前回の形を変える操作だけを並べた JSON だけ。書かなかった部分は前回のまま残る（消えた行はこちらで外す）:
{"ops":[{"put":"L12","to":"n3"},{"island":"i3","title":"…","shape":"tree"},{"node":"n14","in":"i3","label":"…","lines":["L9","L13"]}]}
操作は次のとおり（キーは要るものだけ書く）:
- {"put":"L…","to":"n…"} 行を既存のノードへ入れる（前の場所からは外れる）。{"put":"L…","to":"loose"} は未分類へ。題と同じ言葉の行は {"put":"L…","to":"i…"} で題へ。
- {"node":"n…","in":"i…","parent":"n…","label":"…","lines":["L…"],"q":true} 新しいノード。lines の行はここへ移る。
- {"island":"i…","title":"…","shape":"tree か flow"} 新しい島。中身は node で入れる。
- {"of":"n… か i…","label":"…","parent":"n…","title":"…","shape":"…"} 既存のノードや島を直す（直すキーだけ）。題を広げるのは {"of":"i1","title":"教科"}。
- {"merge":"i…","into":"i…"} 島の中身をまるごと別の島へ移す。
- {"edge":["n…","n…"],"label":"…"} 矢印を足す（flow のとき）。
新しい島とノードの id は、本文で指定したものを順に使う。
新しい行はどれかの操作で必ず置く。変えることが無ければ {"ops":[]}。`;

/** 差分の返事を前回の形に当てた結果。applied は当てた操作、skipped は捨てた操作（知らない id など）の数。 */
export interface OpsResult {
  struct: Struct;
  applied: number;
  skipped: number;
}

/**
 * 差分の返事（{"ops":[…]}）を前回の形に当てる。形の約束はここでコードが守る：
 * 知らない id を指す操作は捨てる、新しい id が既存と重なったら空いている id に振り直す、人が手で置いた項目
 * （pinned）は話題・親・中の行を動かさない、どこにも置かれなかった行は未分類へ入れる。
 * 返事が ops の形でなければ null。結果は呼ぶ側で cleanStruct に通す。
 */
export function applyOps(base: Struct, v: unknown, s: State): OpsResult | null {
  const raw = (v as { ops?: unknown } | null)?.ops;
  if (!Array.isArray(raw)) return null;
  const st: Struct = structuredClone(base);
  const lineIds = new Set(s.lines.map((l) => l.id));
  const textOf = (id: string) => s.lines.find((l) => l.id === id)?.text ?? '';
  const hadLines = new Set(base.islands.flatMap((i) => i.nodes.filter((n) => n.lines.length).map((n) => n.id)));
  const renamed = new Map<string, string>();
  const id = (x: unknown) => (x == null ? '' : (renamed.get(String(x)) ?? String(x)));
  const island = (x: unknown) => st.islands.find((i) => i.id === id(x));
  const nodeAt = (x: unknown) => {
    for (const i of st.islands) {
      const n = i.nodes.find((m) => m.id === id(x));
      if (n) return { i, n };
    }
    return null;
  };
  /** 新しい id：書かれていない・既にあるときはこちらで振る。 */
  const fresh = (x: unknown, p: 'i' | 'n') => {
    const want = x == null ? '' : String(x);
    const taken = p === 'i' ? !!island(want) : !!nodeAt(want);
    if (want && !taken && new RegExp('^' + p + '\\d+$').test(want)) return want;
    const got = nextId(st, p);
    if (want) renamed.set(want, got);
    return got;
  };
  const holder = (l: string) => st.islands.flatMap((i) => i.nodes).find((n) => n.lines.includes(l));
  /** 行を今の場所から外す。手で置いた項目の中の行は動かさない（false）。 */
  const take = (l: string) => {
    if (!lineIds.has(l) || holder(l)?.pinned) return false;
    for (const n of st.islands.flatMap((i) => i.nodes)) n.lines = n.lines.filter((x) => x !== l);
    for (const i of st.islands) if (i.lines) i.lines = i.lines.filter((x) => x !== l);
    st.loose = st.loose.filter((x) => x !== l);
    return true;
  };
  let applied = 0;
  let skipped = 0;
  for (const o of raw as Record<string, unknown>[]) {
    let ok = false;
    if (!o || typeof o !== 'object') {
      skipped++;
      continue;
    }
    if (o.put != null) {
      const l = String(o.put);
      if (o.to === 'loose') {
        if ((ok = take(l))) st.loose.push(l);
      } else {
        const t = nodeAt(o.to);
        const i = t ? undefined : island(o.to);
        if (t && lineIds.has(l) && (ok = take(l))) t.n.lines.push(l);
        else if (i && (ok = take(l))) (i.lines ??= []).push(l); // 題と違う言葉なら settleTitles が項目に戻す
      }
    } else if (o.island != null) {
      st.islands.push({
        id: fresh(o.island, 'i'),
        title: String(o.title ?? ''),
        shape: o.shape === 'flow' ? 'flow' : 'tree',
        nodes: [],
        edges: [],
      });
      ok = true;
    } else if (o.node != null) {
      const home = island(o.in);
      if (home) {
        const p = nodeAt(o.parent);
        const ls = (Array.isArray(o.lines) ? o.lines : []).map(String).filter(take);
        home.nodes.push({
          id: fresh(o.node, 'n'),
          label: String(o.label ?? '') || brief(textOf(ls[0] ?? '')),
          parent: p && p.i === home ? p.n.id : null,
          lines: ls,
          q: !!o.q,
        });
        ok = true;
      }
    } else if (o.of != null) {
      const t = nodeAt(o.of);
      const i = t ? null : island(o.of);
      if (t) {
        if (o.label != null) t.n.label = String(o.label);
        if (o.q != null) t.n.q = !!o.q;
        if (o.parent !== undefined && !t.n.pinned) {
          const p = nodeAt(o.parent);
          if (o.parent === null || o.parent === '') t.n.parent = null;
          else if (p && p.i === t.i && p.n !== t.n) t.n.parent = p.n.id;
        }
        ok = true;
      } else if (i) {
        if (o.title != null) i.title = String(o.title);
        if (o.shape === 'tree' || o.shape === 'flow') i.shape = o.shape;
        ok = true;
      }
    } else if (o.merge != null) {
      const a = island(o.merge);
      const b = island(o.into);
      if (a && b && a !== b) {
        const go = a.nodes.filter((n) => !n.pinned);
        const ids = new Set(go.map((n) => n.id));
        for (const n of go) if (n.parent && !ids.has(n.parent)) n.parent = null;
        b.nodes.push(...go);
        (b.lines ??= []).push(...(a.lines ?? [])); // 題が違えば settleTitles が項目に戻す
        a.lines = [];
        b.edges.push(...a.edges.filter((e) => ids.has(e.from) && ids.has(e.to)));
        a.nodes = a.nodes.filter((n) => n.pinned);
        a.edges = a.edges.filter((e) => !ids.has(e.from) && !ids.has(e.to));
        for (const n of a.nodes) if (n.parent && ids.has(n.parent)) n.parent = null;
        ok = true;
      }
    } else if (Array.isArray(o.edge) && o.edge.length === 2) {
      const f = nodeAt(o.edge[0]);
      const t = nodeAt(o.edge[1]);
      if (f && t && f.i === t.i && !f.i.edges.some((e) => e.from === f.n.id && e.to === t.n.id)) {
        f.i.edges.push({ from: f.n.id, to: t.n.id, label: String(o.label ?? '') });
        ok = true;
      }
    }
    if (ok) applied++;
    else skipped++;
  }
  // 行が出ていって空になった項目は消す（見出しとして残っても、もう行の文を表していない）
  for (const i of st.islands) {
    const parents = new Set(i.nodes.map((n) => n.parent));
    i.nodes = i.nodes.filter((n) => n.lines.length || !hadLines.has(n.id) || parents.has(n.id) || n.pinned);
  }
  st.islands = st.islands.filter((i) => i.nodes.length);
  const at = placed(st);
  for (const l of s.lines) if (!at.has(l.id)) st.loose.push(l.id);
  return { struct: st, applied, skipped };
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
      ...(i.lines?.length ? { lines: i.lines } : {}),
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
      return `${k + 1}. ${forClaude(l.text)}（${where}）`;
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
      if (!n.label) n.label = brief(textOf(n.lines[0])) || '（無題）';
    }
    if (!nodes.length) continue;
    const edges: Edge[] = (Array.isArray(raw.edges) ? (raw.edges as Record<string, unknown>[]) : [])
      .filter((e) => e && by.has(String(e.from)) && by.has(String(e.to)))
      .map((e) => ({ from: String(e.from), to: String(e.to), label: String(e.label ?? '').slice(0, 40) }));
    const shape = s.force !== 'auto' ? s.force : raw.shape === 'flow' ? 'flow' : 'tree';
    const titled = (Array.isArray(raw.lines) ? raw.lines : []).map(String).filter((x) => lineIds.has(x));
    out.push({ id: iid, title: String(raw.title ?? '').slice(0, 80), shape, nodes, edges, lines: titled });
  }
  const loose = (Array.isArray(o.loose) ? o.loose : [])
    .map(String)
    .filter((x) => lineIds.has(x) && !used.has(x));
  return settleTitles({ islands: out, loose: [...new Set(loose)] }, s);
}

/** 題と行が同じ言葉かを見るための形（全角半角・大小・前後の空白・文末の句点の違いは同じとみなす）。 */
const word = (t: string) => t.normalize('NFKC').trim().toLowerCase().replace(/[。．.!！\s]+$/, '');

/**
 * 題と同じ言葉の行は題そのものとして島に持たせ、題の下に同じ言葉を並べない。Claude がどこに置いても
 * （項目・未分類・置き忘れ）ここで揃える。題が変わって言葉が合わなくなった行は、項目に戻す。
 * 問いの行と、人が手で置いた項目はそのまま。
 */
function settleTitles(st: Struct, s: State): Struct {
  const textOf = new Map(s.lines.map((l) => [l.id, l.text]));
  const inNodes = new Set(st.islands.flatMap((i) => i.nodes.flatMap((n) => n.lines)));
  const taken = new Set<string>();
  for (const i of st.islands) {
    const same = (l: string) => {
      const t = textOf.get(l) ?? '';
      return !isQ(t) && word(t) !== '' && word(t) === word(i.title);
    };
    const titled: string[] = [];
    for (const l of i.lines ?? []) {
      if (inNodes.has(l) || taken.has(l)) continue;
      taken.add(l);
      if (same(l)) titled.push(l);
      else i.nodes.push({ id: nextId(st, 'n'), label: brief(textOf.get(l) ?? ''), parent: null, lines: [l], q: isQ(textOf.get(l) ?? '') });
    }
    const linked = new Set(i.edges.flatMap((e) => [e.from, e.to]));
    for (const n of [...i.nodes]) {
      const mine = n.lines.filter(same);
      if (!mine.length || n.pinned || n.q) continue;
      if (mine.length === n.lines.length) {
        if (i.nodes.length === 1 || linked.has(n.id)) continue; // 中身が空になる・矢印が切れるなら残す
        i.nodes = i.nodes.filter((x) => x !== n);
        for (const c of i.nodes) if (c.parent === n.id) c.parent = n.parent;
      } else n.lines = n.lines.filter((l) => !same(l));
      mine.forEach((l) => taken.add(l));
      titled.push(...mine);
    }
    for (const l of s.lines)
      if (!inNodes.has(l.id) && !taken.has(l.id) && same(l.id)) {
        taken.add(l.id);
        titled.push(l.id);
      }
    i.lines = titled;
  }
  // 行の番号を書き忘れた項目（見出しの言葉が、置き場所の無い行の文と同じ）には、その行を持たせる
  const home = () => new Set([...taken, ...st.islands.flatMap((i) => i.nodes.flatMap((n) => n.lines))]);
  let at = home();
  for (const n of st.islands.flatMap((i) => i.nodes)) {
    if (n.lines.length) continue;
    const l = s.lines.find((x) => !at.has(x.id) && word(x.text) !== '' && word(x.text) === word(n.label));
    if (!l) continue;
    n.lines = [l.id];
    at = home();
  }
  // それでも置き場所の無い行は未分類へ（置き忘れで「まだ整理されていない」まま残さない）
  st.loose = st.loose.filter((l) => !at.has(l));
  for (const l of s.lines) if (!at.has(l.id) && !st.loose.includes(l.id)) st.loose.push(l.id);
  return st;
}
