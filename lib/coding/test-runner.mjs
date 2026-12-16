// コーディングエージェントのテストを実行する「信頼できる側」のランナー。cwd = 作業フォルダ で起動する。
//
// AI が書いたコードは、テストファイルごとの子プロセスの中だけで動く（isolation: "process"）。
// 子プロセスには Node の権限モデルをかけ、作業フォルダの読み取りだけを許す（書き込み・子プロセスの起動は禁止）。
// このプロセス自身は AI のコードを読み込まないので、集計結果を AI のコードが偽装することはできない。
//
// 出力:
//  - stdout: 人間（と AI）向けのテスト結果（spec 形式）。AI のコードが出力した文字列も混ざるので、判定には使わない
//  - fd 3  : 判定用の集計（JSON）。AI のコードからは書き込めない
import { createWriteStream } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { run } from "node:test";
import { spec } from "node:test/reporters";

const ws = process.cwd();
const files = (await readdir(path.join(ws, "test")).catch(() => []))
  .filter((f) => f.endsWith(".test.ts"))
  .sort()
  .map((f) => path.join(ws, "test", f));

let summary = null;
const stream = run({
  files,
  cwd: ws,
  isolation: "process",
  execArgv: ["--permission", `--allow-fs-read=${ws}`],
});
// file が無い test:summary が、全ファイルを通した最終集計
stream.on("test:summary", (s) => {
  if (s.file === undefined) summary = s;
});
stream.compose(spec).pipe(process.stdout);
stream.on("close", () => {
  createWriteStream(null, { fd: 3 }).end(JSON.stringify(summary ? { counts: summary.counts, success: summary.success } : null));
});
