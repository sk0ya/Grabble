import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

/** Loomo のペインは、ページのスクリプトより先に `window.__grabbleHost = true` を差し込む。
 * ただし `window.chrome.webview` は初回の読み込みでモジュールより一拍遅れて付くことがあるので
 * （Pochi と同じ事情）、印があるときはブリッジが現れるのを待ってから握手する。 */
async function boot() {
  const w = window as unknown as { __grabbleHost?: boolean; chrome?: { webview?: unknown } };
  if (w.__grabbleHost && !w.chrome?.webview) {
    await new Promise<void>((resolve) => {
      let tries = 0;
      const timer = setInterval(() => {
        if (w.chrome?.webview || ++tries > 100) {
          clearInterval(timer);
          resolve();
        }
      }, 20);
    });
  }
  const { initBridge } = await import('./bridge');
  await initBridge();
  const { default: App } = await import('./App');
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void boot();
