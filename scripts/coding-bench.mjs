#!/usr/bin/env node
// コーディングエージェントを、条件（read_file の区切り × edit_file の照合）ごとに課題を繰り返し実行し、
// 結果を benchmarks/ に保存する。開発サーバ（npm run dev）が起動している前提。
//
// 使い方:
//   node scripts/coding-bench.mjs --chat "llama-8093|/path/model.gguf" \
//     [--tasks 01-discount-bug,04-date-format] [--variants spaces/strict,tab/strict,bar/strict,spaces/indent] \
//     [--trials 2] [--out name]
//
// 成否はプログラム側でテストを流し直した結果（final.verified.passed）で判定する。

import { mkdir, writeFile } from "node:fs/promises";

const BASE = process.env.BENCH_BASE ?? "http://127.0.0.1:3000";
const args = process.argv.slice(2);
const one = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};

const chat = one("chat");
const tasks = one("tasks", "01-discount-bug,04-date-format").split(",");
const variants = one("variants", "spaces/strict,tab/strict,bar/strict,spaces/indent")
  .split(",")
  .map((v) => {
    const [readFormat, editMatch] = v.split("/");
    return { name: v, readFormat, editMatch };
  });
const trials = Number(one("trials", "2"));
const outName = one("out", `coding-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}`);
if (!chat) {
  console.error("--chat を指定してください");
  process.exit(1);
}

async function runStream(body) {
  const res = await fetch(`${BASE}/api/coding`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) return [{ type: "error", message: `HTTP ${res.status}: ${await res.text()}` }];
  return (await res.text())
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
}

const results = [];
const save = async () => {
  await mkdir("benchmarks", { recursive: true });
  await writeFile(`benchmarks/${outName}.json`, JSON.stringify({ chat, tasks, variants, trials, results }, null, 2));
};

// 条件の順序による偏り（サーバの温まり具合など）を減らすため、試行ごとに全条件を一巡させる
for (let t = 1; t <= trials; t++) {
  for (const task of tasks) {
    for (const v of variants) {
      const t0 = Date.now();
      const events = await runStream({ taskId: task, chatModel: chat, variant: { readFormat: v.readFormat, editMatch: v.editMatch } });
      const fin = events.find((e) => e.type === "final");
      const err = events.find((e) => e.type === "error");
      const tools = events.filter((e) => e.type === "tool");
      const edits = tools.filter((e) => e.name === "edit_file");
      const row = {
        task,
        variant: v.name,
        trial: t,
        passed: !!fin?.verified.passed,
        error: err?.message,
        steps: fin?.steps ?? null,
        ms: fin?.ms ?? Date.now() - t0,
        edits: edits.length,
        editFailures: edits.filter((e) => e.output.startsWith("エラー")).length,
        indentFixed: edits.filter((e) => e.output.includes("補正")).length,
        writes: tools.filter((e) => e.name === "write_file").length,
        truncated: events.filter((e) => e.type === "llm" && e.truncated).length,
        completionTokens: fin?.usage.completion_tokens ?? null,
      };
      results.push(row);
      await save();
      console.log(
        `[${t}/${trials}] ${task} ${v.name}: ${row.passed ? "成功" : "失敗"} ` +
          `${row.steps}ターン ${Math.round(row.ms / 1000)}秒 編集${row.edits}(失敗${row.editFailures}/補正${row.indentFixed}) 書込${row.writes}` +
          (row.error ? ` エラー: ${row.error}` : ""),
      );
    }
  }
}

console.log("\n条件別の集計:");
for (const v of variants) {
  const rs = results.filter((r) => r.variant === v.name);
  const ok = rs.filter((r) => r.passed);
  const avg = (xs) => (xs.length ? (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1) : "-");
  console.log(
    `${v.name.padEnd(14)} 成功 ${ok.length}/${rs.length}  平均ターン(成功時) ${avg(ok.map((r) => r.steps))}  ` +
      `編集失敗 ${rs.reduce((a, r) => a + r.editFailures, 0)}/${rs.reduce((a, r) => a + r.edits, 0)}  補正 ${rs.reduce((a, r) => a + r.indentFixed, 0)}`,
  );
}
console.log(`\n保存先: benchmarks/${outName}.json`);
