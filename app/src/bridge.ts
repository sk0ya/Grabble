/**
 * ホスト（Loomo のペイン）とのブリッジ。約束は Pochi と同じで、ページが `{id, op, …}` を
 * postMessage し、ホストが `{id, result}` を返す。最初に `hello` を送り、ホストが答えた ops だけを使う。
 * 詳しくは docs/ブリッジ.md。
 *
 * ホストを `window.chrome.webview` の有無では決めない：他のアプリの WebView2 にも chrome.webview は
 * あるが、答えてはくれない。`hello` に答えたものだけをホストとみなす。
 *
 * 開発サーバー（`npm run dev`）では WebView2 が無いので、Vite の開発用ホスト（devHost.ts）へ
 * HTTP で同じ op を送る。
 */

interface WebViewHost {
  postMessage(msg: unknown): void;
  addEventListener(type: 'message', cb: (e: { data: unknown }) => void): void;
}

const wv: WebViewHost | undefined = (window as unknown as { chrome?: { webview?: WebViewHost } }).chrome
  ?.webview;

/** ホストが `hello` に答えるまでの待ち時間。答えるホストは1フレームで返す。 */
const HANDSHAKE_TIMEOUT_MS = 800;

type Transport = (op: string, args: Record<string, unknown>) => Promise<unknown>;

let transport: Transport | null = null;
let hostOps: ReadonlySet<string> = new Set();
let hostName = '';

/** 繋がっているホストの名前（`hello` の app）。ホスト無しなら空文字。 */
export function host(): string {
  return hostName;
}

/** ホストが op を実装しているか。UI はこれで出し分ける。 */
export function hasOp(op: string): boolean {
  return hostOps.has(op);
}

const pending = new Map<number, (v: unknown) => void>();
let seq = 1;

if (wv) {
  wv.addEventListener('message', (e) => {
    const data = e.data as { id?: number; result?: unknown } | null;
    if (!data || typeof data.id !== 'number') return;
    const resolve = pending.get(data.id);
    if (resolve) {
      pending.delete(data.id);
      resolve(data.result ?? null);
    }
  });
}

const webviewCall: Transport = (op, args) =>
  new Promise((resolve) => {
    const id = seq++;
    pending.set(id, resolve);
    wv!.postMessage({ id, op, ...args });
  });

const devCall: Transport = async (op, args) => {
  const r = await fetch('./__grabble/op', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ op, ...args }),
  });
  return ((await r.json()) as { result?: unknown }).result ?? null;
};

async function handshake(t: Transport): Promise<{ app: string; ops: string[] } | null> {
  const timedOut = Symbol('timeout');
  const res = await Promise.race([
    t('hello', { app: 'grabble', version: 1 }).catch(() => null),
    new Promise<symbol>((r) => setTimeout(() => r(timedOut), HANDSHAKE_TIMEOUT_MS)),
  ]);
  if (res === timedOut || !res || typeof res !== 'object') return null;
  const r = res as { app?: unknown; ops?: unknown };
  const ops = Array.isArray(r.ops) ? r.ops.filter((o): o is string => typeof o === 'string') : [];
  return { app: typeof r.app === 'string' ? r.app : 'host', ops };
}

/** ホストを探して握手する。main.tsx が App を読み込む前に待つので、最初の描画から hasOp が決まっている。 */
export async function initBridge(): Promise<void> {
  const candidates: Transport[] = [];
  if (wv) candidates.push(webviewCall);
  if (import.meta.env.DEV) candidates.push(devCall);
  for (const t of candidates) {
    const h = await handshake(t);
    if (!h) continue;
    transport = t;
    hostOps = new Set(h.ops);
    hostName = h.app;
    return;
  }
}

/** op を呼ぶ。ホストがその op を持たなければ null。 */
export function call<T>(op: string, args: Record<string, unknown> = {}): Promise<T | null> {
  if (!transport || !hostOps.has(op)) return Promise.resolve(null);
  return transport(op, args) as Promise<T | null>;
}
