import { execFile } from "node:child_process";
import { cp, mkdtemp, readdir, readFile, realpath } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

// ─────────────────────────────────────────────────────────────
// コーディング課題と「作業フォルダ」の管理。
// 課題（coding-tasks/<id>）は実行のたびに一時フォルダへ複製し、AI にはその複製だけを触らせる。
// ─────────────────────────────────────────────────────────────

export const TASKS_DIR = path.join(process.cwd(), "coding-tasks");

export type CodingTask = { id: string; title: string; kind: string; instruction: string };

export async function listTasks(): Promise<CodingTask[]> {
  const dirs = (await readdir(TASKS_DIR, { withFileTypes: true })).filter((d) => d.isDirectory());
  return Promise.all(
    dirs
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(async (d) => ({ id: d.name, ...JSON.parse(await readFile(path.join(TASKS_DIR, d.name, "task.json"), "utf8")) })),
  );
}

export async function getTask(id: string): Promise<CodingTask> {
  const task = (await listTasks()).find((t) => t.id === id);
  if (!task) throw new Error(`課題が見つかりません: ${id}`);
  return task;
}

/** 課題を一時フォルダに複製し、その絶対パス（実体パス）を返す。task.json は AI に見せない */
export async function createWorkspace(taskId: string): Promise<string> {
  const src = path.join(TASKS_DIR, taskId);
  const ws = await realpath(await mkdtemp(path.join(os.tmpdir(), `coding-agent-${taskId}-`)));
  await cp(src, ws, { recursive: true, filter: (p) => path.basename(p) !== "task.json" });
  return ws;
}

/**
 * 作業フォルダ内の相対パスを絶対パスに解決する。外に出ようとしたら例外。
 * まだ存在しないファイル（新規作成）も扱えるよう、親フォルダの実体パスで判定する。
 */
export async function resolveInWorkspace(ws: string, rel: string | undefined): Promise<string> {
  const cleaned = (rel ?? ".").replace(/^\/+/, "") || ".";
  const abs = path.resolve(ws, cleaned);
  if (abs !== ws && !abs.startsWith(ws + path.sep)) throw new Error(`作業フォルダの外は参照できません: ${rel}`);
  if (path.relative(ws, abs).split(path.sep).some((s) => s.startsWith("."))) throw new Error(`隠しファイルは参照できません: ${rel}`);
  let probe = abs;
  for (;;) {
    try {
      const real = await realpath(probe);
      if (real !== ws && !real.startsWith(ws + path.sep)) throw new Error("作業フォルダの外は参照できません");
      return abs;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      probe = path.dirname(probe);
    }
  }
}

export type TestResult = { passed: boolean; pass: number; fail: number; output: string; ms: number };

/**
 * テストを実行する。AI が書いたコードはここで実際に動くので、次の制限をかける:
 *  - Node の権限モデル（--permission）で、読み取りは作業フォルダのみ・書き込みと子プロセスは禁止
 *  - 環境変数は PATH と NODE_ENV だけ（API キーなどを渡さない）
 *  - 30 秒でタイムアウト
 * ※ ネットワークアクセスは Node の権限モデルでは制限されない。本格的に使うならコンテナ等で隔離すること。
 */
export function runTests(ws: string): Promise<TestResult> {
  const t0 = Date.now();
  const args = ["--permission", `--allow-fs-read=${ws}`, "--test-isolation=none", "--test", "test/*.test.ts"];
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      args,
      { cwd: ws, env: { PATH: "/usr/bin:/bin", NODE_ENV: "test" }, timeout: 30_000, maxBuffer: 1024 * 1024 },
      (err, stdout, stderr) => {
        const output = (stdout + stderr).trim();
        const num = (label: string) => Number(new RegExp(`^ℹ ${label} (\\d+)`, "m").exec(output)?.[1] ?? 0);
        const pass = num("pass");
        const fail = num("fail");
        const timedOut = !!err && (err as NodeJS.ErrnoException & { killed?: boolean }).killed;
        resolve({
          passed: !err && fail === 0 && pass > 0,
          pass,
          fail,
          output: timedOut ? `${output}\n（30秒でタイムアウトしました）` : output,
          ms: Date.now() - t0,
        });
      },
    );
  });
}
