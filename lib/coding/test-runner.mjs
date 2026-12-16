// コーディングエージェントのテストを実行する「信頼できる側」のランナー。cwd = 作業フォルダ で起動する。
//
// AI が書いたコードは、テストファイルごとの子プロセスの中だけで動く（isolation: "process"）。
// 子プロセスには Node の権限モデルをかけ、作業フォルダの読み取りだけを許す（書き込み・子プロセスの起動は禁止）。
// このプロセス自身は AI のコードを読み込まないので、集計結果を AI のコードが偽装することはできない。
// 権限モデルが本当にかかっているかは、本番のテストの前に確認用のテスト（test-runner-probe.mjs）で確かめ、
// かかっていなければテストを実行せずに止まる（制限できないときは安全側に倒す）。
//
// 出力:
//  - stdout: 人間（と AI）向けのテスト結果（spec 形式）。AI のコードが出力した文字列も混ざるので、判定には使わない
//  - fd 3  : 判定用の集計（JSON）。AI のコードからは書き込めない。確認や実行に失敗したときは null
import { createWriteStream } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { Writable } from "node:stream";
import { run } from "node:test";
import { spec } from "node:test/reporters";
import { fileURLToPath } from "node:url";

const ws = process.cwd();
const PROBE = path.join(path.dirname(fileURLToPath(import.meta.url)), "test-runner-probe.mjs");
const childArgs = (extraRead = []) => ["--permission", `--allow-fs-read=${ws}`, ...extraRead.map((p) => `--allow-fs-read=${p}`)];

const report = (result) => createWriteStream(null, { fd: 3 }).end(JSON.stringify(result));

/** テストを流し、spec 形式の出力を out に書き、最終集計（全ファイルを通したもの）を返す */
function runTests(files, execArgv, out) {
  return new Promise((resolve, reject) => {
    let summary = null;
    const stream = run({ files, cwd: ws, isolation: "process", execArgv });
    // file が無い test:summary が、全ファイルを通した最終集計
    stream.on("test:summary", (s) => {
      if (s.file === undefined) summary = s;
    });
    stream.on("error", reject);
    stream.on("close", () => resolve(summary));
    stream.compose(spec).pipe(out);
  });
}

// 1. 子プロセスに権限モデルがかかっているかを確かめる
let probeLog = "";
const sink = new Writable({
  write(chunk, _enc, cb) {
    probeLog += chunk.toString();
    cb();
  },
});
const probe = await runTests([PROBE], childArgs([PROBE]), sink).catch((e) => {
  probeLog += String(e?.stack ?? e);
  return null;
});
if (!probe?.success || probe.counts.passed !== 1) {
  process.stdout.write(
    "テストを実行しませんでした: 子プロセスに権限モデルがかかっていることを確認できませんでした（Node のバージョンを確認してください）。\n\n" +
      probeLog,
  );
  report(null);
} else {
  // 2. 本番のテスト
  const files = (await readdir(path.join(ws, "test")).catch(() => []))
    .filter((f) => f.endsWith(".test.ts"))
    .sort()
    .map((f) => path.join(ws, "test", f));
  const summary = await runTests(files, childArgs(), process.stdout).catch((e) => {
    process.stdout.write(`\nテストの実行に失敗しました: ${e?.message ?? e}\n`);
    return null;
  });
  report(summary ? { counts: summary.counts, success: summary.success } : null);
}
