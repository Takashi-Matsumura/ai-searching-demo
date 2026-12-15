# Local AI Search Lab — RAG vs Agentic 検索

同じ質問を **RAG（ベクトル検索）** と **Agentic 検索（AI が grep / read_file などのツールを自分で呼ぶ）** に投げ、
途中経過を並べて比較するデモです。AI はすべてローカルの LM Studio で動きます。

## 必要なもの
- Node.js 22+
- [LM Studio](https://lmstudio.ai/)（`lms` CLI）
  - チャットモデル: tool calling 対応のもの（既定: ornith-1.0-9b）
  - 埋め込みモデル: `text-embedding-nomic-embed-text-v1.5`（英語中心・軽量）
  - 比較用（任意）: bge-m3（多言語。`lms get "https://huggingface.co/gpustack/bge-m3-GGUF@Q8_0"`）
    — LM Studio に読み込まれている埋め込みモデルは UI の「RAG A / B」で選べます
- ripgrep（`brew install ripgrep`）

## 起動
```bash
lms server start
lms load <チャットモデル> --context-length 32768
lms load text-embedding-nomic-embed-text-v1.5
npm install
npm run dev   # http://localhost:3000
```
モデル名や検索対象フォルダは `.env.example` を `.env.local` にコピーして変更できます（`CORPUS_DIR` で自分の資料フォルダも検索可能）。

## コードの読みどころ
| ファイル | 内容 |
|---|---|
| `lib/agent.ts` | Agentic 検索の本体。「LLM に聞く → ツールを実行 → 結果を履歴に積む」の while ループ |
| `lib/tools.ts` | AI に渡すツール定義（JSON Schema）と、その実行（ripgrep 呼び出し） |
| `lib/rag.ts` | 従来型 RAG。チャンク分割 → 埋め込み → コサイン類似度で上位 k 件 → 1回で回答 |
| `lib/llm.ts` | LM Studio（OpenAI 互換 API）への素の fetch |
| `corpus/` | 検索対象の架空の社内資料。各プリセット質問の「難しさ」が仕込んである |

## 安全面
ツールが触れるのは `CORPUS_DIR` 配下のみ（`../` やシンボリックリンクでの脱出を拒否）。
サーバは `127.0.0.1` にだけバインドします（`npm run dev` / `npm start`）。`0.0.0.0` などで公開しないでください。
`proxy.ts` の Host / Origin 検査は DNS リバインディングと CSRF への対策で、ネットワークのアクセス制御ではありません。
ripgrep はシェルを介さず `execFile` で起動し、パターンは `-e` で渡しています。
