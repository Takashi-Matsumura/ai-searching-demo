#!/usr/bin/env node
// benchmarks/*.json（scripts/benchmark.mjs の出力）を集計して Markdown の表を出す。
// 使い方: node scripts/summarize.mjs benchmarks/a.json [benchmarks/b.json ...]
import { readFile } from "node:fs/promises";

const files = process.argv.slice(2);
const rows = [];
for (const f of files) rows.push(...JSON.parse(await readFile(f, "utf8")).results);

const name = (chat) => {
  const [provider, model] = chat.split("|");
  return `${model.split("/").pop().replace(/\.gguf$/i, "")} @${provider}`;
};
const METHOD = { rag: "RAG", agent: "Agentic", hybrid: "ハイブリッド" };
const presets = [...new Set(rows.map((r) => r.preset))];
const chats = [...new Set(rows.map((r) => r.chat))];
const methods = ["rag", "agent", "hybrid"].filter((m) => rows.some((r) => r.method === m));
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const mark = (rs) => (rs.length ? rs.map((r) => (r.error ? "E" : r.correct ? "○" : "×")).join("") : "-");

// 1) 正答数のまとめ（モデル × 方式）
console.log("### 正答数（6問中）と平均時間\n");
console.log(`| チャットモデル | ${methods.map((m) => METHOD[m]).join(" | ")} |`);
console.log(`|---|${methods.map(() => "---").join("|")}|`);
for (const c of chats) {
  const cells = methods.map((m) => {
    const rs = rows.filter((r) => r.chat === c && r.method === m);
    const ok = rs.filter((r) => r.correct).length;
    return `${ok}/${rs.length}（平均 ${(avg(rs.map((r) => r.ms)) / 1000).toFixed(0)}秒）`;
  });
  console.log(`| ${name(c)} | ${cells.join(" | ")} |`);
}

// 2) 質問ごとの詳細
console.log("\n### 質問ごとの結果（○正解 ×不正解 E エラー）\n");
const cols = chats.flatMap((c) => methods.map((m) => ({ c, m })));
console.log(`| 質問 | ${cols.map(({ c, m }) => `${name(c).split(" @")[0].slice(0, 14)} ${METHOD[m]}`).join(" | ")} |`);
console.log(`|---|${cols.map(() => "---").join("|")}|`);
for (const p of presets) {
  console.log(`| ${p} | ${cols.map(({ c, m }) => mark(rows.filter((r) => r.chat === c && r.method === m && r.preset === p))).join(" | ")} |`);
}

// 3) エージェントの道具の使い方
console.log("\n### エージェントの動き（平均）\n");
console.log("| チャットモデル | 方式 | LLM呼び出し | ツール実行 | うち semantic_search | 入力トークン |");
console.log("|---|---|---|---|---|---|");
for (const c of chats) {
  for (const m of methods.filter((x) => x !== "rag")) {
    const rs = rows.filter((r) => r.chat === c && r.method === m && !r.error);
    if (!rs.length) continue;
    console.log(
      `| ${name(c)} | ${METHOD[m]} | ${avg(rs.map((r) => r.llmCalls ?? 0)).toFixed(1)} | ${avg(rs.map((r) => r.tools.length)).toFixed(1)} | ${avg(
        rs.map((r) => r.tools.filter((t) => t === "semantic_search").length),
      ).toFixed(1)} | ${Math.round(avg(rs.map((r) => r.promptTokens ?? 0)))} |`,
    );
  }
}
