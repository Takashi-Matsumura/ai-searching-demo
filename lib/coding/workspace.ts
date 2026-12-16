import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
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

export type TestResult = {
  passed: boolean;
  /** 実行されたテストの件数（ランナーの集計） */
  tests: number;
  pass: number;
  fail: number;
  output: string;
  ms: number;
};

/**
 * テストファイル（test/ 以下）への書き込みかどうか。
 * macOS のファイルシステムは大文字・小文字を区別しないので、`Test/a.test.ts` も test/ への書き込みになる。
 * 実体パスで、大文字・小文字を無視して判定する。
 */
export async function isTestPath(ws: string, abs: string): Promise<boolean> {
  let probe = abs;
  let rest = "";
  for (;;) {
    try {
      const real = path.join(await realpath(probe), rest);
      return path.relative(ws, real).split(path.sep)[0].toLowerCase() === "test";
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      rest = path.join(path.basename(probe), rest);
      probe = path.dirname(probe);
    }
  }
}

/** test/ 以下の全ファイルのハッシュ。実行の前後で比べて、テストが書き換えられていないかを確かめる */
export async function hashTests(ws: string): Promise<string> {
  const h = createHash("sha256");
  const walk = async (dir: string): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(dir, e.name);
      h.update(`${path.relative(ws, p)}\0${e.isDirectory() ? "dir" : e.isFile() ? "file" : "other"}\0`);
      if (e.isDirectory()) await walk(p);
      else if (e.isFile()) h.update(await readFile(p));
    }
  };
  await walk(path.join(ws, "test"));
  return h.digest("hex");
}

/** 作業フォルダを削除する（実行の最後に必ず呼ぶ） */
export async function removeWorkspace(ws: string) {
  // 念のため、自分で作った一時フォルダ以外は消さない
  if (!path.basename(ws).startsWith("coding-agent-") || path.dirname(ws) !== (await realpath(os.tmpdir()))) return;
  await rm(ws, { recursive: true, force: true });
}

// macOS の sandbox-exec で、テスト中のネットワークを全面禁止する（localhost の LLM サーバやこのアプリの API も含む）
const SANDBOX_PROFILE = "(version 1)(allow default)(deny network*)";

const TEST_RUNNER = path.join(process.cwd(), "lib", "coding", "test-runner.mjs");

/**
 * テストを実行する。AI が書いたコードはここで実際に動くので、次の制限をかける:
 *  - macOS の sandbox-exec でネットワークを禁止（loopback も含む）
 *  - テストファイルごとの子プロセスで実行し、Node の権限モデルで、読み取りは作業フォルダのみ・書き込みと子プロセスは禁止
 *  - 環境変数は PATH と NODE_ENV だけ（API キーなどを渡さない）
 *  - 30 秒で SIGKILL。リクエストが中止されたときも止める
 * 成否は、AI のコードが書き込めない fd 3 に、ランナー（test-runner.mjs）が書く集計で判定する。
 * 画面に出す出力（stdout）には AI のコードの出力も混ざるので、判定には使わない。
 * ※ これは学習用の簡易な隔離。本格的に使うならコンテナや VM で隔離すること。
 */
export function runTests(ws: string, signal?: AbortSignal): Promise<TestResult> {
  const t0 = Date.now();
  if (process.platform !== "darwin" && process.env.CODING_ALLOW_UNSANDBOXED !== "1") {
    return Promise.resolve({
      passed: false,
      tests: 0,
      pass: 0,
      fail: 0,
      output: "このOSではネットワークを遮断したテスト実行に対応していません（macOS の sandbox-exec を使用）。",
      ms: 0,
    });
  }
  const [cmd, args] =
    process.platform === "darwin"
      ? ["/usr/bin/sandbox-exec", ["-p", SANDBOX_PROFILE, process.execPath, TEST_RUNNER]]
      : [process.execPath, [TEST_RUNNER]];
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd: ws,
      env: { PATH: "/usr/bin:/bin", NODE_ENV: "test" },
      stdio: ["ignore", "pipe", "pipe", "pipe"],
      signal,
      // SIGTERM は無視される可能性があるので、問答無用の SIGKILL で止める
      killSignal: "SIGKILL",
      timeout: 30_000,
    });
    const LIMIT = 1024 * 1024;
    let output = "";
    let summaryJson = "";
    const collect = (chunk: Buffer) => {
      if (output.length < LIMIT) output += chunk.toString();
    };
    child.stdout!.on("data", collect);
    child.stderr!.on("data", collect);
    (child.stdio[3] as NodeJS.ReadableStream).on("data", (c: Buffer) => {
      if (summaryJson.length < 64 * 1024) summaryJson += c.toString();
    });
    child.on("error", () => {}); // 中止（AbortSignal）時のエラーは close で扱う
    child.on("close", (code, sig) => {
      let counts: { tests: number; passed: number; failed: number; cancelled: number } | null = null;
      let success = false;
      try {
        const s = JSON.parse(summaryJson);
        counts = s?.counts ?? null;
        success = s?.success === true;
      } catch {
        // 集計が書かれていない = ランナーが最後まで動かなかった
      }
      const timedOut = sig === "SIGKILL";
      resolve({
        passed: code === 0 && success && !!counts && counts.failed === 0 && counts.cancelled === 0 && counts.passed > 0,
        tests: counts?.tests ?? 0,
        pass: counts?.passed ?? 0,
        fail: counts ? counts.failed + counts.cancelled : 0,
        output: (timedOut ? `${output.trim()}\n（30秒でタイムアウト、または中止されました）` : output).trim(),
        ms: Date.now() - t0,
      });
    });
  });
}
