/**
 * 開発用のホスト。`npm run dev` のブラウザには Loomo のペインがいないので、Vite の開発サーバーが
 * ブリッジの op を代わりに引き受ける（src/bridge.ts の devCall がここへ POST する）。
 * 実装は Loomo のペインに求めるものと同じ約束（docs/ブリッジ.md）で、`claude -p` を子プロセスで呼ぶ。
 * 本番ビルドには入らない（configureServer は開発サーバーでだけ動く）。
 */
import type { Plugin } from 'vite';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** 整理役の速さの段。ホストが実際のモデルに対応させる。 */
const MODEL_FOR: Record<string, string> = { fast: 'haiku', smart: 'sonnet' };

const SYSTEM_PROMPT = 'あなたは思考整理アプリ Grabble の中で動く整理係です。道具は使わず、頼まれた形式の文字だけを返します。';

/** プロジェクトの CLAUDE.md や設定を読み込ませないため、空のフォルダーで動かす。 */
const WORK_DIR = join(tmpdir(), 'grabble-claude');
const STATE_FILE = join(process.cwd(), '.dev-state.json');

export interface ClaudeResult {
  text?: string;
  model?: string;
  usage?: { input: number; output: number; cacheRead: number; cacheWrite: number };
  costUsd?: number;
  error?: string;
}

export function runClaude(prompt: string, tier: string, system?: string): Promise<ClaudeResult> {
  mkdirSync(WORK_DIR, { recursive: true });
  const model = MODEL_FOR[tier] ?? MODEL_FOR.fast;
  const args = [
    '-p', '--output-format', 'json', '--model', model,
    '--tools=', '--strict-mcp-config', '--no-session-persistence',
    '--setting-sources', 'project', '--system-prompt', system ? `${SYSTEM_PROMPT}\n\n${system}` : SYSTEM_PROMPT,
    // 打つたびの整理は考える量を抑える（出力トークンの半分以上が thinking だった。結果は同じ）
    ...(tier === 'smart' ? [] : ['--effort', 'low']),
  ];
  return new Promise((resolve) => {
    const child = spawn('claude', args, { cwd: WORK_DIR, windowsHide: true });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    const timer = setTimeout(() => child.kill(), 180_000);
    child.stdout.on('data', (b: Buffer) => out.push(b));
    child.stderr.on('data', (b: Buffer) => err.push(b));
    child.on('error', (e) => { clearTimeout(timer); resolve({ error: `claude を起動できません：${e.message}` }); });
    child.on('close', (code) => {
      clearTimeout(timer);
      const raw = Buffer.concat(out).toString('utf8');
      try {
        const j = JSON.parse(raw);
        if (j.is_error) { resolve({ error: String(j.result || 'claude がエラーを返しました') }); return; }
        const u = j.usage ?? {};
        resolve({
          text: String(j.result ?? ''),
          model: Object.keys(j.modelUsage ?? {})[0] ?? model,
          usage: {
            input: u.input_tokens ?? 0,
            output: u.output_tokens ?? 0,
            cacheRead: u.cache_read_input_tokens ?? 0,
            cacheWrite: u.cache_creation_input_tokens ?? 0,
          },
          costUsd: j.total_cost_usd,
        });
      } catch {
        resolve({ error: `claude の応答を読めません（終了コード ${code}）：${(Buffer.concat(err).toString('utf8') || raw).slice(0, 300)}` });
      }
    });
    child.stdin.end(prompt, 'utf8');
  });
}

export function devHost(): Plugin {
  return {
    name: 'grabble-dev-host',
    configureServer(server) {
      server.middlewares.use('/__grabble/op', (req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', async () => {
          let result: unknown = null;
          try {
            const msg = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            switch (msg.op) {
              case 'hello':
                result = { app: 'grabble-dev', version: 1, ops: ['claude', 'claudeSystem', 'stateLoad', 'stateSave'] };
                break;
              case 'claude':
                result = await runClaude(String(msg.prompt ?? ''), String(msg.tier ?? 'fast'), msg.system ? String(msg.system) : undefined);
                break;
              case 'stateLoad':
                result = existsSync(STATE_FILE) ? readFileSync(STATE_FILE, 'utf8') : null;
                break;
              case 'stateSave':
                writeFileSync(STATE_FILE, String(msg.content ?? ''), 'utf8');
                result = true;
                break;
            }
          } catch (e) {
            result = { error: String(e) };
          }
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ result }));
        });
      });
    },
  };
}
