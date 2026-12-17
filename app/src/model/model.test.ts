import { describe, expect, it } from 'vitest';
import { toMarkdown } from './markdown';
import { moveTo } from './move';
import { applyOps, cleanStruct, compactStruct, organizeMode, organizePrompt, parseJson } from './organize';
import { readPaste } from './paste';
import { removeLines } from './remove';
import { disp, locations, questions, trail } from './query';
import { dropSample, hasOwn, sampleState } from './sample';
import type { State } from './types';

const askText = (s: State, rethink: boolean) => {
  const a = organizePrompt(s, rethink);
  return a.system + '\n' + a.prompt;
};

const nodeIn = (s: State, islandId: string, nodeId: string) =>
  s.struct!.islands.find((i) => i.id === islandId)?.nodes.find((n) => n.id === nodeId);

describe('cleanStruct', () => {
  it('壊れた参照・重複・循環を直し、知らない行は捨てる', () => {
    const s = sampleState();
    const st = cleanStruct(
      {
        islands: [
          {
            id: 'i1',
            title: 'A',
            shape: 'flow',
            nodes: [
              { id: 'n1', label: 'x', parent: 'n2', lines: ['L1', 'L99'] },
              { id: 'n2', label: '', parent: 'n1', lines: ['L2'] },
              { id: 'n1', label: 'dup', parent: null, lines: ['L3'] },
              { id: 'n3', label: 'y', parent: 'nX', lines: ['L1'] },
            ],
            edges: [{ from: 'n1', to: 'n2' }, { from: 'n1', to: 'nope' }],
          },
          { id: 'i1', title: 'dup island', nodes: [{ id: 'n9', lines: [] }] },
          { id: 'i2', title: 'empty', nodes: [] },
        ],
        loose: ['L4', 'L1', 'L4'],
      },
      s,
    )!;
    expect(st.islands.map((i) => i.id)).toEqual(['i1']);
    const [n1, n2, n3] = st.islands[0].nodes;
    expect(n1.lines).toEqual(['L1']); // L99 は存在しない
    expect(n2.label).toBe('ターミナルの履歴もでかい'); // 空のラベルは行の文で埋める
    expect([n1.parent, n2.parent].includes(null)).toBe(true); // 循環は切る
    expect(n3.parent).toBeNull(); // 無い親
    expect(n3.lines).toEqual([]); // L1 は二重に入れない
    expect(st.islands[0].edges).toHaveLength(1);
    expect(st.loose).toEqual(['L4', 'L3', 'L5', 'L6', 'L7', 'L8', 'L9']); // 返事に無い行は未分類で拾う
  });

  it('行の番号を書き忘れた項目には、同じ言葉の行を持たせる', () => {
    const s: State = { ...sampleState(), lines: [{ id: 'L1', text: 'りんご' }, { id: 'L2', text: 'みかん' }], struct: null };
    const st = cleanStruct({ islands: [{ id: 'i1', title: '果物', nodes: [{ id: 'n1', label: 'りんご' }, { id: 'n2', label: 'みかん' }] }] }, s)!;
    expect(st.islands[0].nodes.map((n) => n.lines)).toEqual([['L1'], ['L2']]);
    expect(st.loose).toEqual([]);
  });

  it('形の指定があれば Claude の選んだ形より優先する', () => {
    const s = { ...sampleState(), force: 'tree' as const };
    const st = cleanStruct({ islands: [{ id: 'i1', shape: 'flow', nodes: [{ id: 'n1', lines: ['L1'] }] }] }, s)!;
    expect(st.islands[0].shape).toBe('tree');
  });

  it('JSON の前後に文や ``` があっても読む', () => {
    expect(parseJson('はい\n```json\n{"islands":[],"loose":[]}\n```')).toEqual({ islands: [], loose: [] });
    expect(parseJson('だめ')).toBeNull();
  });
});

describe('moveTo', () => {
  it('自分の子の下へは動かせない', () => {
    expect(moveTo(sampleState(), 'n1', { type: 'node', id: 'n2' })).toBeNull();
  });

  it('別の話題の題へ落とすと、その話題の一番上に入り、手で置いた印が付く', () => {
    const s = sampleState();
    const st = moveTo(s, 'n6', { type: 'island', id: 'i2' })!;
    const n6 = st.islands.find((i) => i.id === 'i2')!.nodes.find((n) => n.id === 'n6')!;
    expect(n6.parent).toBeNull();
    expect(n6.pinned).toBe(true);
    expect(nodeIn(s, 'i1', 'n6')).toBeDefined(); // 元の状態は書き換えない
  });

  it('子ごと動く', () => {
    const st = moveTo(sampleState(), 'n1', { type: 'node', id: 'n10' })!;
    const i2 = st.islands.find((i) => i.id === 'i2')!;
    expect(i2.nodes.map((n) => n.id)).toEqual(expect.arrayContaining(['n1', 'n2', 'n3', 'n4']));
    expect(i2.nodes.find((n) => n.id === 'n1')!.parent).toBe('n10');
  });

  it('未分類から項目の下へ、項目から未分類へ、新しい話題へ', () => {
    const s = sampleState();
    const a = moveTo(s, 'zL9', { type: 'node', id: 'n10' })!;
    expect(a.loose).toEqual([]);
    const egg = a.islands[1].nodes.find((n) => n.lines[0] === 'L9')!;
    expect(egg.parent).toBe('n10');
    const b = moveTo({ ...s, struct: a }, egg.id, { type: 'loose' })!;
    expect(b.loose).toEqual(['L9']);
    const c = moveTo(s, 'n11', { type: 'new' })!;
    expect(c.islands).toHaveLength(3);
    expect(c.islands[2].nodes[0].id).toBe('n11');
  });

  it('最後の項目を動かした話題は消える', () => {
    const s = sampleState();
    let st = moveTo(s, 'n10', { type: 'loose' })!;
    st = moveTo({ ...s, struct: st }, 'n11', { type: 'loose' })!;
    expect(st.islands.map((i) => i.id)).toEqual(['i1']);
  });
});

describe('画面に出す情報', () => {
  it('行のある項目は打った文をそのまま出す（要約で削らない）', () => {
    const s = sampleState();
    expect(disp(s, nodeIn(s, 'i1', 'n2')!)).toBe('WebView2 が重いのでは');
    expect(disp(s, nodeIn(s, 'i1', 'n6')!)).toBe('どこまで減れば「軽い」と言えるのか');
    expect(disp(s, nodeIn(s, 'i1', 'n1')!)).toBe('疑わしいところ');
  });

  it('話題の移り変わりは続く話題をまとめる', () => {
    expect(trail(sampleState()).map((t) => [t.label, t.count])).toEqual([
      ['メモリが重い件', 6],
      ['LLM', 2],
      ['卵', 1],
    ]);
  });

  it('未解決の問い', () => {
    expect(questions(sampleState())).toEqual([
      'GC の設定で変わる？',
      'どこまで減れば「軽い」と言えるのか',
      '見えてないペインは寝かせていいのか',
    ]);
  });

  it('置き場所は話題と親で表す', () => {
    const loc = locations(sampleState().struct);
    expect(loc.get('n2')).toBe('i1/n1');
    expect(loc.get('zL9')).toBe('~');
  });

  it('Markdown は話題ごとの見出しと箇条書き', () => {
    const md = toMarkdown(sampleState());
    expect(md).toContain('# メモリが重い件\n\n- 疑わしいところ\n  - WebView2 が重いのでは');
    expect(md).toContain('  - ? どこまで減れば「軽い」と言えるのか');
    expect(md).toContain('# 未分類\n\n- 卵');
  });
});

describe('organizePrompt', () => {
  it('前回の形・指示・行を渡し、見直しのときだけ見直しを頼む', () => {
    const s = { ...sampleState(), rules: [{ id: 'R1', text: '家賃と卵は買い物' }] };
    const p = askText(s, false);
    expect(p).toContain('- 家賃と卵は買い物');
    expect(p).toContain('"id":"i1"');
    expect(p).toContain('L9: 卵');
    expect(p).not.toContain('全体の見直し');
    expect(askText(s, true)).toContain('全体の見直し');
  });

  it('前回の形は既定値のキーを省いて渡し、省いた形を cleanStruct が元どおりに読む', () => {
    const s = sampleState();
    const c = JSON.stringify(compactStruct(s.struct!));
    expect(c).not.toContain('"q":false');
    expect(c).not.toContain('"parent":null');
    expect(c).not.toContain('"pinned":false');
    expect(c).not.toContain('"edges":[]');
    expect(c.length).toBeLessThan(JSON.stringify(s.struct).length);
    expect(cleanStruct(JSON.parse(c), s)).toEqual(cleanStruct(s.struct, s));
  });
});

describe('applyOps（差分の返事）', () => {
  const withLine = (text: string) => {
    const s = sampleState();
    return { ...s, lines: [...s.lines, { id: 'L10', text }] };
  };
  const apply = (s: State, ops: unknown[]) => {
    const r = applyOps(s.struct!, { ops }, s)!;
    return { ...r, s: { ...s, struct: cleanStruct(r.struct, s) } };
  };

  it('ふだんは差分、最初と見直しは丸ごとで頼み、差分には次の新しい id を渡す', () => {
    const s = sampleState();
    expect(organizeMode(s, false)).toBe('ops');
    expect(organizeMode(s, true)).toBe('full');
    expect(organizeMode({ ...s, struct: null }, false)).toBe('full');
    const p = askText(s, false);
    expect(p).toContain('{"ops":[');
    expect(p).toContain('新しい島の id は i3 から、新しいノードの id は n12・n13');
    expect(askText(s, true)).toContain('{"islands":[');
  });

  it('指示文（system）は行・前回の形・次の id が変わっても同じ文のまま（キャッシュから読まれるように）', () => {
    const a = sampleState();
    const b = { ...withLine('牛乳も切れてる'), struct: moveTo(a, 'zL9', { type: 'new' }) };
    const pa = organizePrompt(a, false);
    const pb = organizePrompt(b, false);
    expect(pb.system).toBe(pa.system);
    expect(pa.prompt).toContain('i3 から');
    expect(pb.prompt).toContain('i4 から');
    expect(pa.system).not.toContain('L1:');
    expect(pa.prompt).toContain('L1: WebView2');
  });

  it('行を既存の項目・未分類へ置き、新しい話題と項目を作る', () => {
    const { s, applied, skipped } = apply(withLine('牛乳も切れてる'), [
      { island: 'i3', title: '買い物', shape: 'tree' },
      { node: 'n12', in: 'i3', label: '切れているもの', lines: ['L9', 'L10'] },
      { put: 'L8', to: 'n10' },
    ]);
    expect([applied, skipped]).toEqual([3, 0]);
    expect(nodeIn(s, 'i3', 'n12')?.lines).toEqual(['L9', 'L10']);
    expect(s.struct!.loose).toEqual([]);
    expect(nodeIn(s, 'i2', 'n10')?.lines).toEqual(['L7', 'L8']);
    // 行が出ていって空になった項目（AIの今後）は消える
    expect(nodeIn(s, 'i2', 'n11')).toBeUndefined();
  });

  it('既にある id で作ろうとしたら空いている id に振り直し、同じ返事の中の参照も追う', () => {
    const { s } = apply(withLine('牛乳も切れてる'), [
      { island: 'i1', title: '買い物' },
      { node: 'n11', in: 'i1', label: '卵', lines: ['L9'] },
      { put: 'L10', to: 'n11' },
    ]);
    const shop = s.struct!.islands.find((i) => i.title === '買い物')!;
    expect(shop.id).toBe('i3');
    expect(shop.nodes.map((n) => [n.id, n.lines])).toEqual([['n12', ['L9', 'L10']]]);
    expect(nodeIn(s, 'i2', 'n11')?.lines).toEqual(['L8']);
    expect(s.struct!.islands.find((i) => i.id === 'i1')!.title).toBe('メモリが重い件');
  });

  it('知らない id を指す操作は捨て、どこにも置かれなかった新しい行は未分類へ入れる', () => {
    const { s, applied, skipped } = apply(withLine('PerfView で測る'), [
      { put: 'L10', to: 'n99' },
      { node: 'n12', in: 'i9', lines: ['L10'] },
      { merge: 'i1', into: 'i7' },
      'ゴミ',
    ]);
    expect([applied, skipped]).toEqual([0, 4]);
    expect(s.struct!.loose).toEqual(['L9', 'L10']);
  });

  it('人が手で置いた項目は、話題・親・中の行を動かさない', () => {
    const base = sampleState();
    base.struct!.islands[1].nodes[1].pinned = true; // n11 AIの今後
    const { s, skipped } = apply(base, [
      { put: 'L8', to: 'n2' },
      { of: 'n11', parent: 'n10', label: 'AI のこれから' },
      { merge: 'i2', into: 'i1' },
    ]);
    expect(skipped).toBe(1);
    const n11 = nodeIn(s, 'i2', 'n11')!;
    expect([n11.lines, n11.parent, n11.label]).toEqual([['L8'], null, 'AI のこれから']);
    expect(nodeIn(s, 'i1', 'n10')?.lines).toEqual(['L7']);
  });

  it('題・ラベル・親を直し、話題をまとめ、フロー図の矢印を足す', () => {
    const { s } = apply(sampleState(), [
      { of: 'i2', title: 'AI の話', shape: 'flow' },
      { of: 'n11', parent: 'n10', label: 'これから' },
      { edge: ['n10', 'n11'], label: '先は' },
      { edge: ['n10', 'n2'] },
    ]);
    const i2 = s.struct!.islands.find((i) => i.id === 'i2')!;
    expect([i2.title, i2.shape]).toEqual(['AI の話', 'flow']);
    expect(nodeIn(s, 'i2', 'n11')?.parent).toBe('n10');
    expect(i2.edges).toEqual([{ from: 'n10', to: 'n11', label: '先は' }]);

    const m = apply(sampleState(), [{ merge: 'i2', into: 'i1' }]).s;
    expect(m.struct!.islands.map((i) => i.id)).toEqual(['i1']);
    expect(nodeIn(m, 'i1', 'n10')?.lines).toEqual(['L7']);
  });

  it('ops の形でない返事は null（丸ごとの返事として読む）', () => {
    const s = sampleState();
    expect(applyOps(s.struct!, { islands: [] }, s)).toBeNull();
    expect(applyOps(s.struct!, null, s)).toBeNull();
    expect(applyOps(s.struct!, { ops: [] }, s)!.struct).toEqual(s.struct);
  });
});

describe('題と同じ言葉の行', () => {
  const sports = (): State => ({
    ...sampleState(),
    sample: false,
    lines: [{ id: 'L1', text: 'サッカー' }, { id: 'L2', text: '野球' }, { id: 'L3', text: 'スポーツ' }],
    struct: {
      loose: [],
      islands: [
        {
          id: 'i1', title: 'スポーツ', shape: 'tree', edges: [],
          nodes: [
            { id: 'n1', label: 'サッカー', parent: null, lines: ['L1'], q: false },
            { id: 'n2', label: '野球', parent: null, lines: ['L2'], q: false },
          ],
        },
      ],
    },
  });
  const run = (s: State, ops: unknown[]) => cleanStruct(applyOps(s.struct!, { ops }, s)!.struct, s)!;
  const shape = (st: ReturnType<typeof run>) => st.islands.map((i) => [i.title, i.lines, i.nodes.map((n) => [n.id, n.parent, n.lines])]);
  const want = [['スポーツ', ['L3'], [['n1', null, ['L1']], ['n2', null, ['L2']]]]];

  it('Claude が項目・題・未分類のどこに置いても、置き忘れても、題にまとまる', () => {
    for (const ops of [
      [{ node: 'n3', in: 'i1', label: 'スポーツ全般', lines: ['L3'] }],
      [{ put: 'L3', to: 'i1' }],
      [{ put: 'L3', to: 'loose' }],
      [],
    ]) {
      const st = run(sports(), ops);
      expect(shape(st)).toEqual(want);
      expect(st.loose).toEqual([]);
      expect(locations(st).get('tL3')).toBe('i1/');
    }
  });

  it('題と同じ項目の下に中身があれば、中身を題の直下に上げる', () => {
    const st = run(sports(), [
      { node: 'n3', in: 'i1', label: 'スポーツ', lines: ['L3'] },
      { of: 'n1', parent: 'n3' },
      { of: 'n2', parent: 'n3' },
    ]);
    expect(shape(st)).toEqual(want);
  });

  it('題が変わったら行は項目に戻り、消えない', () => {
    const s = sports();
    s.struct = run(s, []);
    const st = run(s, [{ of: 'i1', title: '球技' }]);
    expect(st.islands[0].lines).toEqual([]);
    expect(st.islands[0].nodes.map((n) => n.lines)).toEqual([['L1'], ['L2'], ['L3']]);
  });

  it('問いと、人が手で置いた項目と、それしか無い話題はそのまま', () => {
    const q = sports();
    q.lines[2].text = '? スポーツ';
    expect(run(q, [{ node: 'n3', in: 'i1', lines: ['L3'], q: true }]).islands[0].lines).toEqual([]);
    const p = sports();
    p.struct!.islands[0].nodes.push({ id: 'n3', label: 'スポーツ', parent: null, lines: ['L3'], q: false, pinned: true });
    expect(run(p, []).islands[0].nodes).toHaveLength(3);
    const only = sports();
    only.struct!.islands[0].nodes = [{ id: 'n3', label: 'スポーツ', parent: null, lines: ['L3'], q: false }];
    expect(run(only, []).islands[0].nodes).toHaveLength(1);
  });

  it('話題の中身を全部よそへ動かすと、題だった行は未分類へ移る', () => {
    const s = sports();
    s.struct = run(s, []);
    s.struct = moveTo(s, 'n1', { type: 'new' })!;
    expect(moveTo(s, 'n2', { type: 'loose' })!.loose.sort()).toEqual(['L2', 'L3']);
  });
});

describe('サンプルを消す', () => {
  it('自分で書いていなければ空になる', () => {
    expect(hasOwn(sampleState())).toBe(false);
    expect(dropSample(sampleState())).toMatchObject({ sample: false, seq: 0, lines: [], struct: null });
  });

  it('自分の行・指示・分類は残し、サンプルの行だけ抜く', () => {
    const s = sampleState();
    s.seq = 13;
    s.lines.push({ id: 'L10', text: '計測する' }, { id: 'L11', text: '牛乳' }, { id: 'L12', text: 'まだ整理前' });
    s.rules.push({ id: 'R13', text: '牛乳は買い物' });
    // サンプルの項目 n2（見出し n1 の下）の子に、自分の行が入っている
    s.struct!.islands[0].nodes.push({ id: 'n12', label: '計測', parent: 'n2', lines: ['L10'], q: false, pinned: true });
    s.struct!.loose.push('L11');
    const r = dropSample(s);
    expect(r.lines.map((l) => l.id)).toEqual(['L10', 'L11', 'L12']);
    expect(r.rules).toEqual(s.rules);
    expect(r.seq).toBe(13);
    expect(r.struct!.loose).toEqual(['L11']);
    expect(r.struct!.islands.map((i) => i.id)).toEqual(['i1']);
    expect(r.struct!.islands[0].nodes.map((n) => [n.id, n.parent, n.lines])).toEqual([
      ['n1', null, []],
      ['n12', 'n1', ['L10']],
    ]);
    expect(cleanStruct(r.struct, r)).not.toBeNull();
  });

  it('指示だけ書いていれば指示を残す', () => {
    const s = sampleState();
    s.rules.push({ id: 'R10', text: '短く' });
    expect(dropSample(s)).toMatchObject({ lines: [], rules: [{ id: 'R10' }], struct: null });
  });
});

describe('複数行の貼り付け', () => {
  it('1行なら読まない（末尾の改行だけのときも）', () => {
    expect(readPaste('牛乳')).toBeNull();
    expect(readPaste('牛乳\r\n')).toBeNull();
  });

  it('1行ずつに分け、箇条書きや見出しの印と区切り線を外す', () => {
    const p = readPaste('# 買い物\r\n\r\n- 牛乳\n  * [ ] 卵\n・パン\n1. 洗剤\n② 電池\n---\n> 傘\n| 品 | 数 |\n|---|---|\n| 米 | 2 |')!;
    expect(p.asOne).toBe(false);
    expect(p.lines).toEqual(['買い物', '牛乳', '卵', 'パン', '洗剤', '電池', '傘', '品 | 数', '米 | 2']);
  });

  it('印に似た文は削らない。問いの ? と先頭の ! も残す', () => {
    const t = ['-5度まで下がる', '*.cs を探す', '3.14 は円周率', '2026.12 の予定', '? 誰に頼むか', '!重要'];
    expect(readPaste(t.join('\n'))!.lines).toEqual(t);
  });

  it('コードとログは1つのメモのまま。文章の中のコードブロックだけ1つにする', () => {
    expect(readPaste('function a() {\n  return 1;\n}')!.asOne).toBe(true);
    expect(readPaste('System.Exception: x\n   at A.B.C()\n   at D.E()')!.asOne).toBe(true);
    expect(readPaste('2026-12-17 20:01:02 start\n2026-12-17 20:01:03 end')!.asOne).toBe(true);
    const p = readPaste('これが落ちる\n```ts\nconst a = 1;\nb(a);\n```\n原因は b？')!;
    expect(p.asOne).toBe(false);
    expect(p.lines).toEqual(['これが落ちる', 'const a = 1;\nb(a);', '原因は b？']);
  });

  it('多すぎる行は初めは分けない', () => {
    expect(readPaste(Array.from({ length: 81 }, (_, k) => `項目${k}`).join('\n'))!.asOne).toBe(true);
  });

  it('改行を含むメモは、画面では1行・Claude へも1行・Markdown では全文', () => {
    const s: State = { ...sampleState(), lines: [{ id: 'L1', text: 'const a = 1;\nb(a);\nc();' }], struct: null };
    expect(organizePrompt(s, false).prompt).toContain('L1: const a = 1; ⏎ b(a); ⏎ c();');
    s.struct = cleanStruct({ islands: [] }, s);
    expect(trail(s)[0].label).toBe('const a = 1;（ほか 2 行）');
    expect(toMarkdown(s)).toContain('- const a = 1;（ほか 2 行）\n  ```\n  const a = 1;\n  b(a);\n  c();\n  ```\n');
  });

  it('行を消すと、整理を待たずに形からも消える', () => {
    const s = removeLines(sampleState(), ['L7', 'L8', 'L9', 'L1']);
    expect(s.struct!.loose).toEqual([]);
    expect(s.struct!.islands.map((i) => i.id)).toEqual(['i1']);
    expect(s.struct!.islands[0].nodes.some((n) => n.id === 'n2')).toBe(false);
    expect(removeLines(sampleState(), sampleState().lines.map((l) => l.id)).struct).toBeNull();
  });
});
