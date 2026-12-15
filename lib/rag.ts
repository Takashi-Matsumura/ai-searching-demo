import { stat } from "node:fs/promises";
import { listFiles, readText, toRel } from "./corpus";
import { chat, embed, EMBED_MODEL, type Usage } from "./llm";

// ─────────────────────────────────────────────────────────────
// 従来型 RAG: 「事前にチャンク化してベクトル化」→「質問に近いチャンクを k 件取る」→「それを LLM に渡して回答」
// ベクトルDB の代わりにメモリ上の配列でコサイン類似度を総当たり計算している（仕組みは同じ）。
// ─────────────────────────────────────────────────────────────

export const CHUNK_CHARS = 350;
export const CHUNK_OVERLAP_LINES = 2;
export const DEFAULT_TOP_K = 4;

type Chunk = { path: string; startLine: number; endLine: number; text: string; vector: number[] };
type Index = { signature: string; chunks: Chunk[]; files: number; builtMs: number; dims: number };

// 開発サーバのホットリロードでも消えないよう globalThis にキャッシュ
const g = globalThis as unknown as { __ragIndex?: Index; __ragBuilding?: Promise<Index> };

export type RagEvent =
  | { type: "index"; files: number; chunks: number; dims: number; ms: number; cached: boolean; chunkChars: number; overlapLines: number }
  | { type: "embed_query"; ms: number; preview: number[] }
  | { type: "retrieve"; ms: number; topK: number; hits: { path: string; startLine: number; endLine: number; score: number; text: string }[] }
  | { type: "final"; answer: string; usage: Usage; llmMs: number; ms: number }
  | { type: "error"; message: string };

/** 行単位でまとめて CHUNK_CHARS 文字程度のチャンクに分ける（前後チャンクで数行重複させる） */
export function chunkText(path: string, text: string) {
  const lines = text.split("\n");
  const chunks: Omit<Chunk, "vector">[] = [];
  let start = 0;
  while (start < lines.length) {
    let end = start;
    let size = 0;
    while (end < lines.length && (size === 0 || size + lines[end].length <= CHUNK_CHARS)) {
      size += lines[end].length + 1;
      end++;
    }
    const body = lines.slice(start, end).join("\n").trim();
    if (body) chunks.push({ path, startLine: start + 1, endLine: end, text: body });
    if (end >= lines.length) break;
    start = Math.max(start + 1, end - CHUNK_OVERLAP_LINES);
  }
  return chunks;
}

async function corpusSignature() {
  const files = await listFiles();
  const parts = await Promise.all(
    files.map(async (f) => {
      const s = await stat(f);
      return `${toRel(f)}:${s.size}:${s.mtimeMs}`;
    }),
  );
  return { files, signature: `${EMBED_MODEL}|${parts.join("|")}` };
}

async function buildIndex(files: string[], signature: string): Promise<Index> {
  const t0 = Date.now();
  const raw: Omit<Chunk, "vector">[] = [];
  for (const f of files) raw.push(...chunkText(toRel(f), await readText(f)));

  // nomic-embed は文書側に "search_document: "、質問側に "search_query: " を付ける約束
  const vectors: number[][] = [];
  for (let i = 0; i < raw.length; i += 32) {
    const batch = raw.slice(i, i + 32).map((c) => `search_document: ${c.path}\n${c.text}`);
    vectors.push(...(await embed(batch)));
  }
  const chunks = raw.map((c, i) => ({ ...c, vector: normalize(vectors[i]) }));
  return { signature, chunks, files: files.length, builtMs: Date.now() - t0, dims: vectors[0]?.length ?? 0 };
}

async function getIndex() {
  const { files, signature } = await corpusSignature();
  if (g.__ragIndex?.signature === signature) return { index: g.__ragIndex, cached: true };
  // 同時に2回インデックスを作らないようにする
  g.__ragBuilding ??= buildIndex(files, signature).finally(() => {
    g.__ragBuilding = undefined;
  });
  const index = await g.__ragBuilding;
  g.__ragIndex = index;
  return { index, cached: false };
}

export const RAG_SYSTEM_PROMPT = `あなたは社内資料に基づいて質問に答えるアシスタントです。
以下の「検索で見つかった資料の断片」だけを根拠に、日本語で簡潔に答えてください。
根拠にした断片の番号を [1] のように示してください。
断片に答えが含まれていなければ「資料からは分かりません」と答え、推測で補わないでください。`;

export async function* runRag(question: string, topK = DEFAULT_TOP_K, signal?: AbortSignal): AsyncGenerator<RagEvent> {
  const started = Date.now();

  // ① 事前準備（インデックス作成）: 本来はバッチで事前に済ませておく工程
  const { index, cached } = await getIndex();
  yield {
    type: "index",
    files: index.files,
    chunks: index.chunks.length,
    dims: index.dims,
    ms: index.builtMs,
    cached,
    chunkChars: CHUNK_CHARS,
    overlapLines: CHUNK_OVERLAP_LINES,
  };

  // ② 質問をベクトル化
  let t0 = Date.now();
  const [qv] = await embed([`search_query: ${question}`], signal);
  const q = normalize(qv);
  yield { type: "embed_query", ms: Date.now() - t0, preview: q.slice(0, 8) };

  // ③ 全チャンクとのコサイン類似度を計算し、上位 k 件を取る
  t0 = Date.now();
  const hits = index.chunks
    .map((c) => ({ c, score: dot(q, c.vector) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map(({ c, score }) => ({ path: c.path, startLine: c.startLine, endLine: c.endLine, text: c.text, score }));
  yield { type: "retrieve", ms: Date.now() - t0, topK, hits };

  // ④ 取れたチャンクをプロンプトに詰めて、LLM に 1 回だけ答えさせる
  const context = hits
    .map((h, i) => `[${i + 1}] ${h.path}:${h.startLine}-${h.endLine}\n${h.text}`)
    .join("\n\n---\n\n");
  t0 = Date.now();
  const res = await chat(
    [
      { role: "system", content: RAG_SYSTEM_PROMPT },
      { role: "user", content: `# 検索で見つかった資料の断片\n\n${context}\n\n# 質問\n${question}` },
    ],
    { signal },
  );
  yield { type: "final", answer: res.content || "（回答が空でした）", usage: res.usage, llmMs: Date.now() - t0, ms: Date.now() - started };
}

function normalize(v: number[]) {
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}
function dot(a: number[], b: number[]) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}
