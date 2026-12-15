#!/usr/bin/env node
// benchmarks/*.json（scripts/benchmark.mjs の出力）を集計して Markdown の表を出す。
// 同じ条件を複数回実行していれば、試行ごとの正答数とばらつき（平均・最小〜最大）も出す。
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
const pick = (c, m, p) => rows.filter((r) => r.chat === c && r.method === m && (p === undefined || r.preset === p));

// 1) 試行ごとの正答数（6問中）→ 平均と範囲
console.log("### 正答数（6問中）：試行ごとの値と平均、1問あたり平均時間\n");
console.log(`| チャットモデル | ${methods.map((m) => METHOD[m]).join(" | ")} |`);
console.log(`|---|${methods.map(() => "---").join("|")}|`);
for (const c of chats) {
  const cells = methods.map((m) => {
    const rs = pick(c, m);
    const trials = [...new Set(rs.map((r) => r.trial))].sort();
    const per = trials.map((t) => rs.filter((r) => r.trial === t && r.correct).length);
    const mean = avg(per);
    return `${per.join("・")}（平均 ${mean.toFixed(1)}）${(avg(rs.map((r) => r.ms)) / 1000).toFixed(0)}秒`;
  });
  console.log(`| ${name(c)} | ${cells.join(" | ")} |`);
}

// 2) 質問ごとの正解回数（n回中）
console.log("\n### 質問ごとの正解回数（試行回数中）\n");
const cols = chats.flatMap((c) => methods.map((m) => ({ c, m })));
console.log(`| 質問 | ${cols.map(({ c, m }) => `${name(c).split(" @")[0].slice(0, 12)}@${c.split("|")[0].replace("llama-", "")} ${METHOD[m]}`).join(" | ")} |`);
console.log(`|---|${cols.map(() => "---").join("|")}|`);
for (const p of presets) {
  const cells = cols.map(({ c, m }) => {
    const rs = pick(c, m, p);
    const ok = rs.filter((r) => r.correct).length;
    const err = rs.filter((r) => r.error).length;
    return rs.length ? `${ok}/${rs.length}${err ? ` E${err}` : ""}` : "-";
  });
  console.log(`| ${p} | ${cells.join(" | ")} |`);
}

// 3) エージェントの道具の使い方
console.log("\n### エージェントの動き（平均）\n");
console.log("| チャットモデル | 方式 | LLM呼び出し | ツール実行 | うち semantic_search | ツールなしで回答 | 入力トークン |");
console.log("|---|---|---|---|---|---|---|");
for (const c of chats) {
  for (const m of methods.filter((x) => x !== "rag")) {
    const rs = pick(c, m).filter((r) => !r.error);
    if (!rs.length) continue;
    console.log(
      `| ${name(c)} | ${METHOD[m]} | ${avg(rs.map((r) => r.llmCalls ?? 0)).toFixed(1)} | ${avg(rs.map((r) => r.tools.length)).toFixed(1)} | ${avg(
        rs.map((r) => r.tools.filter((t) => t === "semantic_search").length),
      ).toFixed(1)} | ${rs.filter((r) => r.tools.length === 0).length}/${rs.length} | ${Math.round(avg(rs.map((r) => r.promptTokens ?? 0)))} |`,
    );
  }
}
