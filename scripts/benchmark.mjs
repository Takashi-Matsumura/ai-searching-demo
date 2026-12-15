#!/usr/bin/env node
// RAG / Agentic(grep) / ハイブリッド を、複数のチャットモデルで全プリセット質問に対して実行し、
// 自動採点した結果を benchmarks/ に保存する。開発サーバ（npm run dev）が起動している前提。
//
// 使い方:
//   node scripts/benchmark.mjs --chat "llama-8093|/path/model.gguf" --chat "lmstudio|model-id" \
//     --embed "llama-8090|/path/bge-m3.gguf" [--methods rag,agent,hybrid] [--trials 1] [--trial-offset 0] [--out name]
//   --trial-offset は既存の結果に試行を追加するときに使う（例: 1回目が済んでいれば 1 を指定すると 2,3 回目として記録）
//
// 採点はプリセットの expect（正解に含まれるべき語の正規表現）にすべて一致したら正解、という単純なもの。

import { mkdir, writeFile } from "node:fs/promises";

const BASE = process.env.BENCH_BASE ?? "http://localhost:3000";
const args = process.argv.slice(2);
const multi = (name) => args.flatMap((a, i) => (a === `--${name}` ? [args[i + 1]] : []));
const one = (name, def) => multi(name)[0] ?? def;

const chats = multi("chat");
const embed = one("embed");
const methods = one("methods", "rag,agent,hybrid").split(",");
const trials = Number(one("trials", "1"));
const trialOffset = Number(one("trial-offset", "0"));
const outName = one("out", `bench-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}`);
if (!chats.length || !embed) {
  console.error("--chat（1つ以上）と --embed を指定してください");
  process.exit(1);
}

const presets = await (await fetch(`${BASE}/api/presets`)).json();

/** NDJSON を最後まで読み、イベント配列を返す */
async function runStream(path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) return [{ type: "error", message: `HTTP ${res.status}: ${await res.text()}` }];
  const text = await res.text();
  return text
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
}

function grade(answer, expect) {
  const missing = expect.filter((re) => !new RegExp(re, "i").test(answer));
  return { correct: missing.length === 0, missing };
}

const results = [];
const save = async () => {
  await mkdir("benchmarks", { recursive: true });
  await writeFile(`benchmarks/${outName}.json`, JSON.stringify({ embed, methods, trials, results }, null, 2));
};

for (const chat of chats) {
  for (const method of methods) {
    for (const p of presets) {
      for (let t = 1; t <= trials; t++) {
        const t0 = Date.now();
        const body = { question: p.question, topK: 4, chatModel: chat, embedModel: embed, hybrid: method === "hybrid" };
        const events = await runStream(method === "rag" ? "/api/rag" : "/api/agentic", body);
        const fin = events.find((e) => e.type === "final");
        const err = events.find((e) => e.type === "error");
        const tools = events.filter((e) => e.type === "tool").map((e) => e.name);
        const answer = fin?.answer ?? "";
        const g = grade(answer, p.expect);
        const row = {
          chat,
          method,
          preset: p.label,
          trial: trialOffset + t,
          correct: !err && g.correct,
          missing: g.missing,
          error: err?.message,
          ms: fin?.ms ?? Date.now() - t0,
          llmCalls: method === "rag" ? 1 : (fin?.llmCalls ?? null),
          tools,
          promptTokens: fin?.usage?.prompt_tokens ?? null,
          completionTokens: fin?.usage?.completion_tokens ?? null,
          answer,
        };
        results.push(row);
        await save();
        const short = chat.split("|")[1].split("/").pop();
        console.log(
          `${row.correct ? "○" : "×"} [${row.trial}] ${short} ${method.padEnd(6)} ${p.label} ${(row.ms / 1000).toFixed(1)}s` +
            (row.tools.length ? ` tools=${row.tools.join(",")}` : "") +
            (err ? ` ERROR ${err.message.slice(0, 100)}` : g.missing.length ? ` missing=${g.missing.join(",")}` : ""),
        );
      }
    }
  }
}
console.log(`\n保存しました: benchmarks/${outName}.json`);
