// test-runner.mjs が、本番のテストの前に同じ設定の子プロセスで流す「確認用のテスト」。
// 子プロセスに Node の権限モデルが本当にかかっているかを確かめる。
// Node のバージョンなどの理由で設定が無視されていたら、ここが失敗し、ランナーはテストを実行せずに止まる。
import assert from "node:assert/strict";
import { test } from "node:test";

test("子プロセスに権限モデルがかかっている", () => {
  assert.ok(process.permission, "権限モデルが有効になっていません");
  assert.equal(process.permission.has("fs.write"), false, "ファイルの書き込みが許可されています");
  assert.equal(process.permission.has("child"), false, "子プロセスの起動が許可されています");
  assert.equal(process.permission.has("worker"), false, "Worker の起動が許可されています");
  assert.equal(process.permission.has("fs.read", "/etc/hosts"), false, "作業フォルダの外の読み取りが許可されています");
});
