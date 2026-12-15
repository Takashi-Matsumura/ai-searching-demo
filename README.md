# Local AI Search Lab — RAG vs Agentic 検索

同じ質問を **RAG（ベクトル検索）**、**Agentic 検索（AI が grep などのツールを自分で呼ぶ）**、
**ハイブリッド型エージェント（ベクトル検索も道具の一つとして持つ）** に投げ、
途中経過を並べて比較する学習用の Web アプリです。AI はすべて手元のローカル LLM（LM Studio / llama.cpp）で動きます。

「最近の AI 検索が強くなったのは、tool calling の精度が上がり、grep のような単純な道具を
AI 自身がうまく使えるようになったからではないか？」という問いを、目で見て確かめるために作りました。

## できること

- **4 方式を並べて実行**：RAG（埋め込みモデルを変えて A/B 2 つまで）、Agentic（grep）、ハイブリッド
- **AI の動きが見える**：各ターンの思考過程、実際に実行したコマンド（`rg -n ...`）、その結果、最終回答
- **根拠をたどれる**：回答や検索結果の `ファイル:行番号` をクリックすると、元の資料の該当行を開く
- **モデルを切り替えられる**：LM Studio / llama.cpp など複数の OpenAI 互換サーバのモデルを画面で選択
- **検索精度だけを比べる表**：LLM を通さず、埋め込みモデルごとに正解の根拠が何位に来たかを表示
- **舞台裏の表示**：AI に渡しているシステムプロンプトとツール定義（JSON）をそのまま表示

検索対象は架空の会社「ほしぞら物流」の社内資料とソースコード（`corpus/`）です。
各プリセット質問には「完全一致の識別子」「網羅的な列挙」「言い換え」「複数ホップ」などの難しさを仕込んであります。

## Agentic 検索の仕組み（要点）

AI 自身はファイルを検索しません。「次にどのツールを、どんな引数で実行してほしいか」を JSON で返すだけです。
実際に grep を実行するのはこちらのプログラムで、その結果を会話に追加して AI に返し、また次の一手を聞きます。
AI がツールを呼ばずに文章を返したら、それが最終回答です（`lib/agent.ts`）。

```ts
for (let step = 1; step <= 10; step++) {
  const res = await chat(model, messages, { tools });  // LLM に次の一手を聞く
  if (res.toolCalls.length === 0) return res.content;  // ツールを呼ばない＝回答
  messages.push({ role: "assistant", tool_calls: res.toolCalls });
  for (const call of res.toolCalls) {
    const out = await runTool(call.name, call.arguments); // こちらで grep を実行
    messages.push({ role: "tool", tool_call_id: call.id, content: out });
  }
}
```

## 必要なもの

- Node.js 22 以上
- ripgrep（`brew install ripgrep`）
- OpenAI 互換 API を持つローカル LLM サーバ（どちらか、または両方）
  - [LM Studio](https://lmstudio.ai/)
  - [llama.cpp](https://github.com/ggml-org/llama.cpp) の `llama-server`
- モデル
  - チャット用：tool calling に対応したもの（例: Ornith 1.0 9B、Qwen3.5-35B-A3B、Gemma 4 12B など）
  - 埋め込み用：日本語の資料なら多言語モデルを推奨（例: bge-m3）

## セットアップ

```bash
npm install
cp .env.example .env.local   # 接続先とモデルを編集
npm run dev                  # http://localhost:3000
```

### LM Studio を使う場合

```bash
lms server start
lms load <チャットモデル> --context-length 32768
lms get "https://huggingface.co/gpustack/bge-m3-GGUF@Q8_0"   # 埋め込み（初回のみ）
lms load text-embedding-bge-m3
```

### llama.cpp を使う場合

`llama-server` は 1 プロセス 1 モデルなので、チャット用と埋め込み用でポートを分けて起動します。

```bash
# チャット用（tool calling には --jinja が必要。新しい版では既定で有効）
llama-server -m <chat-model>.gguf --host 127.0.0.1 --port 8080 --jinja -c 32768 -ngl 999
# 埋め込み用
llama-server -m bge-m3-Q4_K_M.gguf --host 127.0.0.1 --port 8090 --embedding -c 8192 -b 2048 -ub 2048
```

### 接続先の設定（`.env.local`）

```bash
# 接続する OpenAI 互換サーバの一覧。kind: "lmstudio" のときはモデルの種類（チャット/埋め込み）を自動判定
LLM_PROVIDERS=[{"id":"lmstudio","label":"LM Studio","baseUrl":"http://localhost:1234/v1","kind":"lmstudio"},{"id":"llama-chat","label":"llama.cpp :8080","baseUrl":"http://127.0.0.1:8080/v1"},{"id":"llama-embed","label":"llama.cpp :8090","baseUrl":"http://127.0.0.1:8090/v1"}]

# 既定のモデル（"プロバイダID|モデルID"）。省略時は見つかったものを使う
DEFAULT_CHAT_MODEL=llama-chat|<モデルID>
DEFAULT_EMBED_MODEL=llama-embed|<モデルID>

# 検索対象フォルダ（省略時は ./corpus）。自分の資料フォルダも検索できる
# CORPUS_DIR=/path/to/your/docs
```

llama.cpp のモデル ID は、サーバの `/v1/models` が返す値（モデルファイルのパス）です。
埋め込みモデルかどうかは、名前に `embed` / `bge` / `e5` / `gte` / `nomic` を含むかで判定します。

## ベンチマーク

全プリセット質問を、指定したチャットモデル × 方式で実行し、自動採点します（開発サーバの起動が前提）。

```bash
node scripts/benchmark.mjs \
  --chat "llama-chat|<モデルID>" --chat "lmstudio|<モデルID>" \
  --embed "llama-embed|<モデルID>" --trials 3 --out my-run
node scripts/summarize.mjs benchmarks/my-run.json
```

採点は、回答に正解のキーワード（`lib/presets.ts` の `expect`）がすべて含まれているかで判定する簡易なものです。
実施した結果と考察は [`benchmarks/REPORT.md`](benchmarks/REPORT.md) にあります。

## コードの読みどころ

| ファイル | 内容 |
|---|---|
| `lib/agent.ts` | エージェントの本体。「LLM に聞く → ツールを実行 → 結果を履歴に積む」のループ |
| `lib/tools.ts` | AI に渡すツール定義（JSON Schema）と実行。grep（ripgrep）・read_file・list_files・semantic_search |
| `lib/rag.ts` | RAG。チャンク分割 → 埋め込み → コサイン類似度で上位 k 件 → 1 回で回答 |
| `lib/providers.ts` | LM Studio / llama.cpp など複数の OpenAI 互換サーバとモデルの管理 |
| `lib/llm.ts` | チャット・埋め込み API への素の `fetch`（SDK は使っていない） |
| `lib/presets.ts` | プリセット質問、正解の根拠箇所、採点基準 |
| `corpus/` | 検索対象の架空の社内資料 |

## 安全面

- ツールが触れるのは `CORPUS_DIR` 配下だけです。`../`、シンボリックリンク、隠しファイル（`.git` など）への参照は拒否します。
- ripgrep はシェルを介さず `execFile` で起動し、パターンは `-e` で渡しています。
- 接続先の LLM サーバは環境変数でのみ設定します。ブラウザからは ID でしか指定できず、任意の URL には接続しません。
- サーバは `127.0.0.1` にだけバインドします（`npm run dev` / `npm start`）。`0.0.0.0` などで公開しないでください。
  `proxy.ts` の Host / Origin 検査は DNS リバインディングと CSRF への対策で、ネットワークのアクセス制御ではありません。

## ライセンス

[MIT](LICENSE)
