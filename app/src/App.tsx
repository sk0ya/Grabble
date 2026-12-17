import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { host } from './bridge';
import { MapView } from './components/MapView';
import { Menu } from './components/Menu';
import { Obake } from './components/Obake';
import { attachDrag } from './drag';
import { askClaude, canAskClaude, loadState, saveState, type ClaudeReply } from './host';
import { toMarkdown } from './model/markdown';
import { moveTo } from './model/move';
import { applyOps, cleanStruct, organizeMode, organizePrompt, parseJson, reflectPrompt } from './model/organize';
import { allNodes, brief, disp, idsOf, locations, placed, textOf, trail } from './model/query';
import { readPaste, type Pasted } from './model/paste';
import { removeLines } from './model/remove';
import { dropSample, freshState, hasOwn } from './model/sample';
import { isQ, isRule, type Force, type State, type Usage } from './model/types';
import { drawArrows, play, rects, reduced, startWander, stopMotion } from './motion';

/** 入力が止まってから整理するまでの間。 */
const IDLE_MS = 1800;

/** 画面の見た目の好み。メモではないので、ワークスペースごとのメモとは別に、全体で1つ覚える。 */
const loadPref = (key: string, fallback: boolean) => {
  try {
    const v = localStorage.getItem('grabble.' + key);
    return v === null ? fallback : v !== 'off';
  } catch {
    return fallback;
  }
};
const savePref = (key: string, on: boolean) => {
  try {
    localStorage.setItem('grabble.' + key, on ? 'on' : 'off');
  } catch {
    /* 覚えられなくても、この画面では切り替わる */
  }
};

/** 縦に積む狭い幅か（styles.css の幅の区切りと同じ値）。 */
const NARROW = matchMedia('(max-width: 820px)');

type Status = { text: string; kind?: 'busy' | 'err' };

const stamp = (s: State) => s.lines.map((l) => l.id).join(',') + '|' + s.rules.map((r) => r.id).join(',');

function addUsage(u: Usage, r: ClaudeReply['usage']): Usage {
  if (!r) return { ...u, calls: u.calls + 1 };
  return {
    calls: u.calls + 1,
    input: u.input + r.input + (r.cacheRead ?? 0) + (r.cacheWrite ?? 0),
    output: u.output + r.output,
  };
}

const NO_HOST = 'Claude を呼べるホストがありません。Loomo のペインか、開発サーバー（npm run dev）で開いてください';

export default function App() {
  const [s, setS] = useState<State | null>(null);
  const sRef = useRef<State | null>(null);
  const [prevIds, setPrevIds] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState<Status>({ text: '' });
  const [meta, setMeta] = useState<string | null>(null);
  const [copyText, setCopyText] = useState<string | null>(null);
  /** 少しの間だけ出す、やり直しの知らせ：全部消した（前の状態に戻せる）か、複数行を貼り付けた（入れ方を変えられる）。 */
  const [undo, setUndo] = useState<{ cleared: State } | { pasted: Pasted; ids: string[]; asOne: boolean } | null>(null);
  const [showObake, setShowObake] = useState(() => loadPref('obake', true));
  /** 入力した行の一覧を開いているか。狭い幅と広い幅で別々に覚える（狭い幅では、初めは畳んで整理結果に高さを回す）。 */
  const [narrow, setNarrow] = useState(NARROW.matches);
  const [openWide, setOpenWide] = useState(() => loadPref('lines.wide', true));
  const [openNarrow, setOpenNarrow] = useState(() => loadPref('lines.narrow', false));
  const sideOpen = narrow ? openNarrow : openWide;

  const mapWrap = useRef<HTMLDivElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const linesEl = useRef<HTMLUListElement>(null);
  const trailEl = useRef<HTMLElement>(null);
  const obake = useRef<HTMLDivElement>(null);
  const newZone = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const busy = useRef(false);
  const again = useRef(false);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const undoTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const anim = useRef<{ before: Map<string, DOMRect>; prevLoc: Map<string, string> } | null>(null);

  /** 状態を変えて保存する。非同期の処理からも最新を読めるよう、ref と同時に持つ。 */
  const update = useCallback((fn: (x: State) => State) => {
    if (!sRef.current) return;
    const n = fn(sRef.current);
    sRef.current = n;
    setS(n);
    saveState(n);
  }, []);

  useEffect(() => {
    const theme = new URLSearchParams(location.search).get('theme');
    if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
    if (host()) document.documentElement.dataset.host = host();
    void loadState().then((st) => {
      sRef.current = st;
      setS(st);
      if (!canAskClaude()) setStatus({ text: NO_HOST, kind: 'err' });
    });
  }, []);

  const schedule = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void organizeRef.current(false), IDLE_MS);
  }, []);

  const organize = async (rethink: boolean) => {
    clearTimeout(timer.current);
    const cur = sRef.current;
    if (!cur) return;
    if (!canAskClaude()) return setStatus({ text: NO_HOST, kind: 'err' });
    if (busy.current) {
      again.current = true;
      return;
    }
    if (!cur.lines.length) {
      update((x) => ({ ...x, struct: null }));
      dirty.current = false;
      return setStatus({ text: '' });
    }
    busy.current = true;
    again.current = false;
    setStatus({ text: rethink ? '全体を整理し直しています…' : '整理しています…', kind: 'busy' });
    const snap = stamp(cur);
    const mode = organizeMode(cur, rethink);
    try {
      const r = await askClaude(organizePrompt(cur, rethink), rethink ? 'smart' : 'fast');
      busy.current = false;
      const now = sRef.current!;
      const reply = parseJson(r.text);
      // 差分は待っている間に人が手で動かした分も含めて、今の形に当てる
      const ops = mode === 'ops' && now.struct ? applyOps(now.struct, reply, now) : null;
      const st = cleanStruct(ops ? ops.struct : reply, now);
      if (!st) {
        update((x) => ({ ...x, usage: addUsage(x.usage, r.usage) }));
        return setStatus({ text: 'Claude の応答を読み取れませんでした。「今すぐ整理」で再試行してください', kind: 'err' });
      }
      if (mapWrap.current) anim.current = { before: rects(mapWrap.current), prevLoc: locations(now.struct) };
      setPrevIds(idsOf(now.struct));
      dirty.current = stamp(now) !== snap;
      update((x) => ({ ...x, struct: st, usage: addUsage(x.usage, r.usage) }));
      setStatus(dirty.current ? { text: '整理しています…', kind: 'busy' } : { text: '整理しました' });
      if (dirty.current || again.current) schedule();
    } catch (e) {
      busy.current = false;
      setStatus({ text: '整理に失敗しました：' + (e instanceof Error ? e.message : String(e)), kind: 'err' });
    }
  };
  const organizeRef = useRef(organize);
  organizeRef.current = organize;

  // おばけはふだんも画面の中にいて、うろついている
  const ready = !!s;
  useEffect(() => (ready && obake.current ? startWander(obake.current) : undefined), [ready, showObake]);

  // 整理の結果が描かれたら、前の位置から動かす
  useLayoutEffect(() => {
    const a = anim.current;
    if (!a || !s || !mapWrap.current) return;
    anim.current = null;
    void play({
      root: mapWrap.current,
      scroller: mapWrap.current,
      obake: obake.current,
      before: a.before,
      prevLoc: a.prevLoc,
      nowLoc: locations(s.struct),
    });
  }, [s?.struct]);

  // 話題の移り変わりは1行で、いちばん新しい話題を見せる
  useLayoutEffect(() => {
    if (trailEl.current) trailEl.current.scrollLeft = trailEl.current.scrollWidth;
  }, [s?.struct]);

  useEffect(() => {
    const on = () => setNarrow(NARROW.matches);
    NARROW.addEventListener('change', on);
    return () => NARROW.removeEventListener('change', on);
  }, []);

  // 矢印は描くたびに引き直す（大きさが変わったときも）
  useLayoutEffect(() => drawArrows(mapWrap.current));
  useEffect(() => {
    const el = mapWrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => drawArrows(el));
    ro.observe(el);
    return () => ro.disconnect();
  }, [s !== null]);

  // 入力した行の一覧は、いちばん下（新しい行）を見せる
  useLayoutEffect(() => {
    const ul = linesEl.current;
    if (ul) ul.scrollTop = ul.scrollHeight;
  }, [s?.lines.length, sideOpen]);

  useEffect(() => {
    const area = mapWrap.current;
    const zone = newZone.current;
    if (!area || !zone) return;
    return attachDrag({
      area,
      newZone: zone,
      zoneAnchor: () => toolbar.current,
      enabled: () => !!sRef.current?.struct,
      onDrop: (key, tg) => {
        const cur = sRef.current;
        if (!cur) return;
        const st = moveTo(cur, key, tg);
        if (!st) return;
        setPrevIds(idsOf(cur.struct));
        update((x) => ({ ...x, struct: st }));
        setStatus({ text: '移動しました。この位置は今後の整理でも維持されます' });
        schedule();
      },
    });
  }, [s !== null, update, schedule]);

  if (!s) return null;

  const addLine = (raw: string) => {
    const t = raw.trim();
    if (!t) return;
    if (isRule(t)) {
      update((x) => ({ ...x, seq: x.seq + 1, rules: [...x.rules, { id: 'R' + (x.seq + 1), text: t.replace(/^[!！]\s*/, '') }] }));
      setStatus({ text: '指示を受け付けました。入力が止まったら整理し直します' });
    } else {
      update((x) => ({ ...x, seq: x.seq + 1, lines: [...x.lines, { id: 'L' + (x.seq + 1), text: t }] }));
      setStatus({ text: '入力が止まったら整理します' });
    }
    dirty.current = true;
    schedule();
  };

  const setForce = (f: Force) => {
    const cur = sRef.current!;
    if (cur.struct && f !== 'auto' && mapWrap.current) {
      // 形の切り替えは置き場所を変えないので、前の置き場所をそのまま渡す（おばけは出ない）
      anim.current = { before: rects(mapWrap.current), prevLoc: locations(cur.struct) };
      setPrevIds(idsOf(cur.struct));
      update((x) => ({
        ...x,
        force: f,
        struct: x.struct && { ...x.struct, islands: x.struct.islands.map((i) => ({ ...i, shape: f })) },
      }));
    } else update((x) => ({ ...x, force: f }));
    void organize(false);
  };

  const toggleObake = () => {
    const on = !showObake;
    setShowObake(on);
    savePref('obake', on);
  };

  const toggleSide = () => {
    (narrow ? setOpenNarrow : setOpenWide)(!sideOpen);
    savePref(narrow ? 'lines.narrow' : 'lines.wide', !sideOpen);
  };

  const reflect = async () => {
    const cur = sRef.current!;
    if (!canAskClaude()) return setStatus({ text: NO_HOST, kind: 'err' });
    if (!cur.lines.length) return setStatus({ text: 'まだ何も入力されていません' });
    setMeta('考え方を振り返っています…');
    try {
      const r = await askClaude(reflectPrompt(cur), 'smart');
      update((x) => ({ ...x, usage: addUsage(x.usage, r.usage) }));
      setMeta(r.text || '（応答が空でした）');
    } catch (e) {
      setMeta('振り返りに失敗しました：' + (e instanceof Error ? e.message : String(e)));
    }
  };

  const copy = async () => {
    const md = toMarkdown(sRef.current!);
    setCopyText(null);
    try {
      await navigator.clipboard.writeText(md);
      setStatus({ text: 'Markdown をコピーしました' });
    } catch {
      setCopyText(md);
    }
  };

  const offerUndo = (u: NonNullable<typeof undo>) => {
    setUndo(u);
    clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setUndo(null), 'pasted' in u ? 15000 : 8000);
  };

  /** 複数行を入れる。replace は、入れ方を変えるときに抜く前の行。 */
  const addPasted = (pasted: Pasted, asOne: boolean, replace: string[] = []) => {
    const texts = asOne ? [pasted.whole] : pasted.lines;
    const ids = texts.map((_, k) => 'L' + (sRef.current!.seq + 1 + k));
    update((x) => {
      const y = replace.length ? removeLines(x, replace) : x;
      return { ...y, seq: y.seq + texts.length, lines: [...y.lines, ...texts.map((text, k) => ({ id: ids[k], text }))] };
    });
    offerUndo({ pasted, ids, asOne });
    setStatus({ text: '入力が止まったら整理します' });
    dirty.current = true;
    schedule();
  };

  const removeRows = (ids: string[]) => {
    update((x) => removeLines(x, ids));
    dirty.current = true;
    schedule();
  };

  const clearAll = () => {
    const cur = sRef.current!;
    if (!cur.lines.length && !cur.rules.length) return;
    stopMotion(obake.current);
    offerUndo({ cleared: cur });
    setPrevIds(new Set());
    update((x) => freshState(x));
    setStatus({ text: '' });
  };

  /** 項目をクリックすると、その項目への指示を書き始める。 */
  const pick = (e: MouseEvent | KeyboardEvent) => {
    const el = (e.target as Element).closest<HTMLElement>('[data-pick],[data-pickline]');
    if (!el) return;
    let label = '';
    if (el.dataset.pickline) label = brief(textOf(s, el.dataset.pickline));
    else {
      const n = allNodes(s.struct).find((x) => x.id === el.dataset.pick);
      if (n) label = disp(s, n);
    }
    if (!label || !input.current) return;
    input.current.value = `! 「${label}」は `;
    input.current.focus();
    input.current.setSelectionRange(input.current.value.length, input.current.value.length);
  };

  const steps = s.struct ? trail(s) : [];
  const done = placed(s.struct);
  const loose = new Set(s.struct?.loose ?? []);
  const waiting = s.lines.filter((l) => !done.has(l.id));
  const u = s.usage;

  return (
    <>
      <header>
        <h1>Grabble</h1>
        <p>
          思いついたことを下の欄に1行ずつ入力してください。入力が少し止まると、Claude が話題ごとに整理します。項目はドラッグして自分で動かすこともできます。
        </p>
      </header>
      <main className={sideOpen ? undefined : 'folded'}>
        <section aria-label="整理結果">
          <div className="row toolbar" ref={toolbar}>
            <button onClick={() => void organize(false)}>今すぐ整理</button>
            <button className="ic" title="Markdown をコピー" aria-label="Markdown をコピー" disabled={!s.lines.length} onClick={() => void copy()}>
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
                <path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" />
              </svg>
              <span>コピー</span>
            </button>
            <button className="ic" title="すべて消去" aria-label="すべて消去" disabled={!s.lines.length && !s.rules.length} onClick={clearAll}>
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M2.5 4.5h11M6 4.5v-2h4v2M4 4.5l.6 9h6.8l.6-9M6.8 7v4M9.2 7v4" />
              </svg>
              <span>すべて消去</span>
            </button>
            <span className={`status ${status.kind ?? ''}`} role="status" title={status.text}>
              {status.text}
            </span>
            <Menu label="その他の操作">
              <div role="group" aria-label="表示形式">
                <span className="lab">表示形式</span>
                {(
                  [
                    ['auto', '自動'],
                    ['tree', 'ツリー'],
                    ['flow', 'フロー図'],
                  ] as const
                ).map(([f, label]) => (
                  <button key={f} aria-pressed={s.force === f} onClick={() => setForce(f)}>
                    {label}
                  </button>
                ))}
              </div>
              <hr />
              <button onClick={() => void organize(true)}>全体を整理し直す</button>
              <button onClick={() => void reflect()}>考え方を振り返る</button>
              <hr />
              <button onClick={toggleObake}>{showObake ? 'おばけを隠す' : 'おばけを出す'}</button>
            </Menu>
          </div>
          {copyText !== null && (
            <div className="copybox">
              <p className="hint">自動でコピーできませんでした。下の文字を選択してコピーしてください。</p>
              <textarea readOnly value={copyText} aria-label="Markdown" onFocus={(e) => e.target.select()} />
            </div>
          )}
          {meta !== null && (
            <div className="meta">
              <div className="row between">
                <h2>考え方の振り返り</h2>
                <button onClick={() => setMeta(null)}>閉じる</button>
              </div>
              <p>{meta}</p>
            </div>
          )}
          <div
            className="mapwrap"
            ref={mapWrap}
            onClick={pick}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && (e.target as Element).closest('[data-pick],[data-pickline]')) {
                e.preventDefault();
                pick(e);
              }
            }}
          >
            <MapView state={s} prevIds={prevIds} />
            {waiting.length > 0 && (
              <div className="wait">
                <h2>まだ整理されていない行</h2>
                <div>
                  {waiting.map((l) => (
                    <span key={l.id} data-w={l.id}>
                      {brief(l.text)}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
          {steps.length > 0 && (
            <nav className="trail" ref={trailEl} aria-label="話題の移り変わり" title="話題の移り変わり" onWheel={(e) => (e.currentTarget.scrollLeft += e.deltaY)}>
              <span className="lab">話題の移り変わり</span>
              {steps.map((st, k) => (
                <span key={k} className="step">
                  {k > 0 && (
                    <span className="to" aria-hidden="true">
                      →
                    </span>
                  )}
                  <button
                    className={`${st.home === '~' ? 'lz' : ''}${k === steps.length - 1 ? ' now' : ''}`}
                    title={`${st.count}行`}
                    onClick={() =>
                      document
                        .getElementById(st.home === '~' ? 'loose' : 'isl-' + st.home)
                        ?.scrollIntoView({ block: 'start', behavior: reduced() ? 'auto' : 'smooth' })
                    }
                  >
                    {st.label.length > 24 ? st.label.slice(0, 23) + '…' : st.label}
                    {st.count > 1 && st.home !== '~' ? ` ×${st.count}` : ''}
                  </button>
                </span>
              ))}
            </nav>
          )}
          <div className="newzone" ref={newZone} hidden>
            ここにドロップすると新しい話題になります
          </div>
        </section>
        <section className={`side${sideOpen ? ' open' : ''}`} aria-label="入力した行">
          {s.sample && (
            <div className="note">
              {hasOwn(s) ? 'サンプルのメモが混ざっています。' : 'サンプルのメモです。'}
              <button
                onClick={() => {
                  const kept = hasOwn(s);
                  stopMotion(obake.current);
                  setPrevIds(idsOf(s.struct));
                  update(dropSample);
                  setStatus({ text: kept ? 'サンプルだけ消しました。自分で書いた分は残しています' : '' });
                  if (kept) {
                    dirty.current = true;
                    schedule();
                  }
                  input.current?.focus();
                }}
              >
                {hasOwn(s) ? 'サンプルだけ消す' : 'サンプルを消して始める'}
              </button>
            </div>
          )}
          <button className="toggle" aria-expanded={sideOpen} onClick={toggleSide} title={sideOpen ? '畳む' : '開く'}>
            {/* 矢印は畳まれる向き：広い幅では右端へ、狭い幅では下で上下に */}
            <span className="arrow">{narrow ? (sideOpen ? '▾' : '▸') : sideOpen ? '▸' : '◂'}</span> 入力した行（
            <span className="num">{s.lines.length}</span>）
            {s.rules.length > 0 && (
              <>
                ・指示（<span className="num">{s.rules.length}</span>）
              </>
            )}
          </button>
          <ul className="lines" ref={linesEl}>
            {s.lines.map((l) => (
              <li
                key={l.id}
                data-l={l.id}
                className={`${isQ(l.text) ? 'q' : ''}${s.struct && !done.has(l.id) ? ' wait' : ''}${loose.has(l.id) ? ' lz' : ''}`}
              >
                <span>{l.text}</span>
                <button
                  className="x"
                  aria-label="この行を削除"
                  onClick={() => removeRows([l.id])}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
          {s.rules.length > 0 && <h2 className="rules-h">整理への指示</h2>}
          <div className="rules">
            {s.rules.map((r) => (
              <div key={r.id}>
                <span>{r.text}</span>
                <button
                  className="x"
                  aria-label="この指示を取り消す"
                  onClick={() => {
                    update((x) => ({ ...x, rules: x.rules.filter((y) => y.id !== r.id) }));
                    dirty.current = true;
                    setStatus({ text: '指示を取り消しました。入力が止まったら整理し直します' });
                    schedule();
                  }}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        </section>
      </main>
      <footer>
        {undo && (
          <div className="toast">
            {'cleared' in undo ? (
              <>
                <span>すべて消去しました</span>
                <button
                  onClick={() => {
                    update(() => undo.cleared);
                    setUndo(null);
                  }}
                >
                  元に戻す
                </button>
              </>
            ) : (
              <>
                <span>{undo.asOne ? '1つのメモとして入れました' : `${undo.ids.length}行に分けて入れました`}</span>
                <button onClick={() => addPasted(undo.pasted, !undo.asOne, undo.ids)}>
                  {undo.asOne ? `${undo.pasted.lines.length}行に分ける` : '1つにまとめる'}
                </button>
                <button
                  onClick={() => {
                    removeRows(undo.ids);
                    setUndo(null);
                    input.current?.focus();
                  }}
                >
                  取り消す
                </button>
              </>
            )}
          </div>
        )}
        <input
          ref={input}
          autoFocus
          autoComplete="off"
          placeholder="思いついたことを入力して Enter（複数行の貼り付けもできます）"
          aria-label="1行を入力"
          onPaste={(e) => {
            // 1行の貼り付けはふつうの入力。複数行は、書きかけの文に差し込んだうえでそのまま入れる
            const el = e.currentTarget;
            const text = e.clipboardData.getData('text/plain');
            if (!readPaste(text)) return;
            e.preventDefault();
            const pasted = readPaste(el.value.slice(0, el.selectionStart ?? 0) + text + el.value.slice(el.selectionEnd ?? 0));
            if (!pasted) return;
            el.value = '';
            addPasted(pasted, pasted.asOne);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              addLine(e.currentTarget.value);
              e.currentTarget.value = '';
            } else if (dirty.current) schedule();
          }}
        />
        <p className="hint">
          <span className="long">
            行頭に <b>?</b> を付けると問いになります。<b>!</b> を付けると整理への指示になります（例：! 家賃と卵は買い物にまとめて）。項目をクリックすると、その項目への指示を書き始められます。
          </span>
          <span className="short">
            行頭の <b>?</b> で問い、<b>!</b> で整理への指示。項目をクリックすると、その項目への指示を書けます。
          </span>
        </p>
        <p className="hint">
          {u.calls > 0 &&
            `Claude の呼び出し：${u.calls} 回／入力 ${u.input.toLocaleString()} トークン／出力 ${u.output.toLocaleString()} トークン`}
          {host() && <span className="hostname">　ホスト：{host()}</span>}
        </p>
      </footer>
      {showObake && <Obake ref={obake} />}
    </>
  );
}
