# AGENTS.md

Grabble：何も考えずに1行ずつ入力すると、Claude が話題ごとに整理する道具。Web のページ（React 19 + TypeScript + Vite、
`app/`）で、本命の置き場は Loomo のペイン。概要は README.md、判断の理由は docs/設計.md、ホストとの約束は docs/ブリッジ.md。

## Commands

```powershell
cd app
npm run dev     # 開発用ホスト（app/devHost.ts）が claude -p を呼ぶ。本物の整理を試せる
npm test        # vitest（model/ の中身）
npm run build   # tsc --noEmit + vite build
```

## 決まり

- 画面の文言・コメントは日本語。自然な日本語で、用語は「話題」「未分類」「整理への指示」「ツリー」「フロー図」に揃える
  （内部名の island / loose / rule は画面に出さない）。「手が止まる」は使わない（マスターハンドと紛れる）→「入力が止まる」。
- ホストに頼むことは必ずブリッジの op（docs/ブリッジ.md）を通す。op を足すときは docs/ブリッジ.md と devHost.ts も直す。
- 画面に依存しない中身は `src/model/` に置き、テストを付ける。Claude の返事は必ず `cleanStruct` を通す。
- 形を暴れさせない：前回の形を渡して最小限だけ変えさせる。大きく組み替えるのは人が「全体を整理し直す」を押したときだけ。
- マスターハンドが運ぶのは置き場所（話題か親）が変わった項目だけ。新しいかどうかは前の整理に居たかで決める（motion.ts）。
- 行のある項目は入力した文をそのまま出す（Claude の要約で削らない）。
- ドラッグはブラウザ標準の drag & drop を使わずポインターを自分で追う（埋め込み先で効かないことがある）。
- 外部の字やスクリプトを読み込まない（Loomo のペインはネットに出られないことがある）。
- 情報は密に並べる（大きな見出し・余白を足さない）。
- 動きを足したら、実際にブラウザで動かして確かめる（headless Edge と DevTools プロトコルで実マウス操作を送れる）。
