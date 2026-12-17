import { call, hasOp } from './bridge';
import { sampleState } from './model/sample';
import { emptyUsage, type State } from './model/types';

/** Claude の速さの段。ホストが実際のモデルに対応させる（docs/ブリッジ.md）。 */
export type Tier = 'fast' | 'smart';

export interface ClaudeReply {
  text: string;
  usage?: { input: number; output: number; cacheRead?: number; cacheWrite?: number };
  model?: string;
}

export const canAskClaude = () => hasOp('claude');

/**
 * Claude に頼む。ホストが答えないか、エラーなら例外。system（毎回ほぼ同じ指示文）は、ホストが受け取れると
 * 名乗ったとき（ops の claudeSystem）だけ分けて送る。名乗らないホストは system を知らずに捨てるので、1通にまとめる。
 */
export async function askClaude(ask: string | { system?: string; prompt: string }, tier: Tier): Promise<ClaudeReply> {
  const { system, prompt } = typeof ask === 'string' ? { system: undefined, prompt: ask } : ask;
  const split = !!system && hasOp('claudeSystem');
  const r = await call<{ text?: string; error?: string; usage?: ClaudeReply['usage']; model?: string }>('claude', {
    ...(split ? { system } : {}),
    prompt: system && !split ? `${system}\n\n${prompt}` : prompt,
    tier,
  });
  if (!r) throw new Error('Claude を呼べるホストがありません');
  if (r.error) throw new Error(r.error);
  return { text: String(r.text ?? ''), usage: r.usage, model: r.model };
}

const KEY = 'grabble-state-v1';

function valid(v: unknown): State | null {
  const s = v as Partial<State> | null;
  if (!s || !Array.isArray(s.lines)) return null;
  return {
    sample: !!s.sample,
    seq: Number(s.seq) || 0,
    force: s.force === 'tree' || s.force === 'flow' ? s.force : 'auto',
    lines: s.lines,
    rules: Array.isArray(s.rules) ? s.rules : [],
    struct: s.struct && Array.isArray(s.struct.islands) ? { islands: s.struct.islands, loose: s.struct.loose ?? [] } : null,
    usage: s.usage ?? emptyUsage(),
  };
}

/** 保存したメモを読む。ホストが保存の口を持っていればそちら（Loomo ならワークスペースごと）、無ければこのブラウザ。 */
export async function loadState(): Promise<State> {
  try {
    const raw = hasOp('stateLoad') ? await call<string>('stateLoad') : localStorage.getItem(KEY);
    const s = raw ? valid(JSON.parse(raw)) : null;
    if (s) return s;
  } catch {
    /* 読めなければサンプルから */
  }
  return sampleState();
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;

/** 保存する。打鍵のたびに書かないよう、少しまとめてから書く。 */
export function saveState(s: State): void {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const raw = JSON.stringify(s);
    if (hasOp('stateSave')) void call('stateSave', { content: raw });
    else
      try {
        localStorage.setItem(KEY, raw);
      } catch {
        /* 保存できない環境ではそのまま */
      }
  }, 400);
}
