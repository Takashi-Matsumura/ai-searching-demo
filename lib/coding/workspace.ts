import { execFile } from "node:child_process";
import { cp, mkdtemp, readdir, readFile, realpath, rm } from "node:fs/promises";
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

/** 作業フォルダを削除する（実行の最後に必ず呼ぶ） */
export async function removeWorkspace(ws: string) {
  // 念のため、自分で作った一時フォルダ以外は消さない
  if (!path.basename(ws).startsWith("coding-agent-") || path.dirname(ws) !== (await realpath(os.tmpdir()))) return;
  await rm(ws, { recursive: true, force: true });
}

// macOS の sandbox-exec で、テスト中のネットワークを全面禁止する（localhost の LLM サーバやこのアプリの API も含む）
const SANDBOX_PROFILE = "(version 1)(allow default)(deny network*)";

/**
 * テストを実行する。AI が書いたコードはここで実際に動くので、次の制限をかける:
 *  - macOS の sandbox-exec でネットワークを禁止（loopback も含む）
 *  - Node の権限モデル（--permission）で、読み取りは作業フォルダのみ・書き込みと子プロセスは禁止
 *  - 環境変数は PATH と NODE_ENV だけ（API キーなどを渡さない）
 *  - 30 秒で SIGKILL。リクエストが中止されたときも止める
 * ※ これは学習用の簡易な隔離。本格的に使うならコンテナや VM で隔離すること。
 */
export function runTests(ws: string, signal?: AbortSignal): Promise<TestResult> {
  const t0 = Date.now();
  if (process.platform !== "darwin" && process.env.CODING_ALLOW_UNSANDBOXED !== "1") {
    return Promise.resolve({
      passed: false,
      pass: 0,
      fail: 0,
      output: "このOSではネットワークを遮断したテスト実行に対応していません（macOS の sandbox-exec を使用）。",
      ms: 0,
    });
  }
  const nodeArgs = ["--permission", `--allow-fs-read=${ws}`, "--test-isolation=none", "--test", "test/*.test.ts"];
  const [cmd, args] =
    process.platform === "darwin"
      ? ["/usr/bin/sandbox-exec", ["-p", SANDBOX_PROFILE, process.execPath, ...nodeArgs]]
      : [process.execPath, nodeArgs];
  return new Promise((resolve) => {
    execFile(
      cmd,
      args,
      {
        cwd: ws,
        env: { PATH: "/usr/bin:/bin", NODE_ENV: "test" },
        timeout: 30_000,
        // SIGTERM は無視される可能性があるので、問答無用の SIGKILL で止める（子プロセスは権限モデルで禁止済み）
        killSignal: "SIGKILL",
        signal,
        maxBuffer: 1024 * 1024,
      },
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
          output: timedOut ? `${output}\n（30秒でタイムアウト、または中止されました）` : output,
          ms: Date.now() - t0,
        });
      },
    );
  });
}
