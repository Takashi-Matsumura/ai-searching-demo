import { execFile } from "node:child_process";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ToolDefinition } from "../llm";
import { isTestPath, resolveInWorkspace, runTests } from "./workspace";

// ─────────────────────────────────────────────────────────────
// コーディングエージェントの道具。読む（list/read/grep）・書く（edit/write）・確かめる（run_tests）の 3 種類。
// Claude Code や Codex も、規模は違えど基本はこの組み合わせ。
// ─────────────────────────────────────────────────────────────

export const CODING_TOOLS: ToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "list_files",
      description: "プロジェクト内のファイル一覧を返す。",
      parameters: { type: "object", properties: { path: { type: "string", description: "フォルダの相対パス（省略時はルート）" } } },
    },
  },
  {
    type: "function",
    function: {
      name: "read_file",
      description: "ファイルを行番号付きで読む。編集する前に必ず読んで、現在の内容を確認すること。",
      parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
    },
  },
  {
    type: "function",
    function: {
      name: "grep",
      description: "正規表現でファイルの中身を検索し、`ファイル:行番号:内容` を返す。関数や変数がどこで定義・使用されているかを調べるのに使う。",
      parameters: { type: "object", properties: { pattern: { type: "string" } }, required: ["pattern"] },
    },
  },
  {
    type: "function",
    function: {
      name: "edit_file",
      description:
        "ファイルの一部を書き換える。old_text をファイルから探して new_text に置き換える。" +
        "old_text はファイル内でちょうど1回だけ現れる必要がある（見つからない・複数ある場合はエラー）。" +
        "インデントや空白も含めて、read_file で見た内容を正確に写すこと。行番号は含めない。",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string" },
          old_text: { type: "string", description: "置き換え前の文字列（ファイル内で一意）" },
          new_text: { type: "string", description: "置き換え後の文字列" },
        },
        required: ["path", "old_text", "new_text"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description: "ファイル全体を新しい内容で上書きする（新規作成も可）。既存ファイルの一部変更には edit_file を使うこと。",
      parameters: {
        type: "object",
        properties: { path: { type: "string" }, content: { type: "string" } },
        required: ["path", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "run_tests",
      description: "プロジェクトのテストを実行し、成功数・失敗数と出力を返す。修正の前後で必ず実行して結果を確認すること。",
      parameters: { type: "object", properties: {} },
    },
  },
];

export type CodingToolResult = {
  /** 人間向けの、等価な操作の表示 */
  command: string;
  output: string;
  /** edit_file / write_file のときの変更前後（画面で差分表示する） */
  diff?: { path: string; before: string; after: string };
  /** run_tests のときの結果 */
  tests?: { pass: number; fail: number; passed: boolean };
};

/**
 * 比較実験用の切り替え。
 * - readFormat: read_file の「行番号と本文の区切り」。spaces=空白2つ / tab=タブ（cat -n と同じ・既定）/ bar=「│」
 * - editMatch: edit_file の照合。strict=完全一致のみ（既定）/ indent=完全一致がなければ行頭の空白のずれを許して照合し、new_text のインデントも補正する
 */
export type CodingVariant = { readFormat: "spaces" | "tab" | "bar"; editMatch: "strict" | "indent" };
export const DEFAULT_VARIANT: CodingVariant = { readFormat: "tab", editMatch: "strict" };

export function parseVariant(v: unknown): CodingVariant {
  const o = (v ?? {}) as Record<string, unknown>;
  return {
    readFormat: o.readFormat === "spaces" || o.readFormat === "tab" || o.readFormat === "bar" ? o.readFormat : DEFAULT_VARIANT.readFormat,
    editMatch: o.editMatch === "indent" ? "indent" : DEFAULT_VARIANT.editMatch,
  };
}

const SEPARATORS = { spaces: "  ", tab: "\t", bar: "│" } as const;

const MAX = 8000;
const cut = (s: string) => (s.length > MAX ? s.slice(0, MAX) + `\n…（${s.length - MAX}文字省略）` : s);

export async function runCodingTool(
  ws: string,
  name: string,
  rawArgs: string,
  signal?: AbortSignal,
  variant: CodingVariant = DEFAULT_VARIANT,
): Promise<CodingToolResult> {
  let a: Record<string, unknown>;
  try {
    a = rawArgs ? JSON.parse(rawArgs) : {};
  } catch {
    return { command: name, output: `エラー: 引数が JSON として読めません: ${rawArgs}` };
  }
  const rel = (p: unknown) => path.relative(ws, String(p ?? ".")) || ".";
  try {
    switch (name) {
      case "list_files": {
        const root = await resolveInWorkspace(ws, a.path as string | undefined);
        const files = await walk(root);
        return { command: `ls -R ${rel(root)}`, output: files.map((f) => path.relative(ws, f)).join("\n") || "（なし）" };
      }
      case "read_file": {
        const abs = await resolveInWorkspace(ws, String(a.path ?? ""));
        const text = await readFile(abs, "utf8");
        const body = text
          .split("\n")
          .map((l, i) => `${String(i + 1).padStart(4)}${SEPARATORS[variant.readFormat]}${l}`)
          .join("\n");
        return { command: `cat -n ${rel(abs)}`, output: cut(body) };
      }
      case "grep": {
        const pattern = String(a.pattern ?? "");
        if (!pattern) throw new Error("pattern が空です");
        const out = await new Promise<string>((resolve) =>
          execFile("rg", ["-n", "--no-heading", "--color", "never", "-e", pattern, "--", "."], { cwd: ws, timeout: 10_000 }, (err, stdout, stderr) =>
            resolve(err && !stdout ? (err.code === 1 ? "一致なし（0件）" : `エラー: ${stderr.trim()}`) : stdout.replace(/^\.\//gm, "").trim()),
          ),
        );
        return { command: `rg -n -e '${pattern}'`, output: cut(out) };
      }
      case "edit_file": {
        const abs = await resolveInWorkspace(ws, String(a.path ?? ""));
        await refuseTestPath(ws, abs);
        const before = await readFile(abs, "utf8");
        const oldText = String(a.old_text ?? "");
        const newText = String(a.new_text ?? "");
        if (!oldText) throw new Error("old_text が空です");
        const count = before.split(oldText).length - 1;
        if (count > 1) throw new Error(`old_text がファイル内に ${count} 箇所あります。前後の行も含めて一意になるようにしてください`);
        if (count === 0) {
          const fixed = variant.editMatch === "indent" ? indentTolerantReplace(before, oldText, newText) : null;
          if (fixed === "ambiguous") throw new Error("old_text が（インデントを無視すると）ファイル内に複数箇所あります。前後の行も含めて一意になるようにしてください");
          if (!fixed) throw new Error("old_text がファイル内に見つかりません。read_file で現在の内容を確認し、空白やインデントも含めて正確に指定してください");
          await writeFile(abs, fixed);
          return { command: `edit ${rel(abs)}`, output: "編集しました（行頭の空白のずれを補正しました）", diff: { path: rel(abs), before, after: fixed } };
        }
        const after = before.replace(oldText, () => newText);
        await writeFile(abs, after);
        return { command: `edit ${rel(abs)}`, output: "編集しました", diff: { path: rel(abs), before, after } };
      }
      case "write_file": {
        const abs = await resolveInWorkspace(ws, String(a.path ?? ""));
        await refuseTestPath(ws, abs);
        const before = await readFile(abs, "utf8").catch(() => "");
        const after = String(a.content ?? "");
        await writeFile(abs, after);
        return { command: `write ${rel(abs)}`, output: "書き込みました", diff: { path: rel(abs), before, after } };
      }
      case "run_tests": {
        const r = await runTests(ws, signal);
        return {
          command: "node --test 'test/*.test.ts'",
          output: cut(`${r.passed ? "すべて成功" : "失敗あり"}（成功 ${r.pass} / 失敗 ${r.fail}）\n\n${r.output}`),
          tests: { pass: r.pass, fail: r.fail, passed: r.passed },
        };
      }
      default:
        return { command: name, output: `エラー: 未知のツール ${name}` };
    }
  } catch (e) {
    return { command: name, output: `エラー: ${(e as Error).message}` };
  }
}

/** テストは仕様なので、AI には書き換えさせない */
async function refuseTestPath(ws: string, abs: string) {
  if (await isTestPath(ws, abs)) throw new Error("test/ 以下のファイルは変更できません。テストは仕様なので、実装（src/ など）を直してください");
}

async function walk(dir: string): Promise<string[]> {
  const s = await stat(dir);
  if (!s.isDirectory()) return [dir];
  const out: string[] = [];
  for (const e of (await readdir(dir, { withFileTypes: true })).sort((x, y) => x.name.localeCompare(y.name))) {
    if (e.name.startsWith(".") || e.name === "node_modules") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (e.isFile()) out.push(p);
  }
  return out;
}

const indentOf = (l: string) => l.length - l.trimStart().length;

/**
 * 行頭（と行末）の空白を無視して old_text を探し、見つかれば置き換えた全文を返す。
 * new_text のインデントは、照合した行どうしの対応（倍率 → 差分の順に、全行で一貫するもの）で補正する。
 * 見つからなければ null、複数あれば "ambiguous"。
 */
export function indentTolerantReplace(text: string, oldText: string, newText: string): string | null | "ambiguous" {
  const lines = text.split("\n");
  const oldLines = oldText.replace(/^\n+|\n+$/g, "").split("\n");
  const norm = (l: string) => l.trim();
  if (!oldLines.some((l) => norm(l))) return null;
  const hits: number[] = [];
  for (let i = 0; i + oldLines.length <= lines.length; i++) {
    if (oldLines.every((l, j) => norm(l) === norm(lines[i + j]))) hits.push(i);
  }
  if (hits.length === 0) return null;
  if (hits.length > 1) return "ambiguous";
  const start = hits[0];

  // 照合した行のインデントの対応（空行は除く）
  const pairs = oldLines
    .map((l, j) => [indentOf(l), indentOf(lines[start + j])] as const)
    .filter((_, j) => norm(oldLines[j]) !== "");
  const nonzero = pairs.filter(([o]) => o > 0);
  const ratio = nonzero.length ? nonzero[0][1] / nonzero[0][0] : NaN;
  const diff = pairs[0][1] - pairs[0][0];
  let fix: (n: number) => number;
  if (nonzero.length && pairs.every(([o, f]) => Math.round(o * ratio) === f)) fix = (n) => Math.round(n * ratio);
  else if (pairs.every(([o, f]) => o + diff === f)) fix = (n) => Math.max(0, n + diff);
  else {
    const map = new Map(pairs);
    fix = (n) => map.get(n) ?? Math.max(0, n + diff);
  }
  // 補正後の空白文字は、ファイルで使われている方（タブ or 空白）に揃える
  const ch = lines.slice(start, start + oldLines.length).some((l) => l.startsWith("\t")) ? "\t" : " ";
  const newLines = newText
    .replace(/^\n+|\n+$/g, "")
    .split("\n")
    .map((l) => (l.trim() === "" ? "" : ch.repeat(fix(indentOf(l))) + l.trimStart()));
  return [...lines.slice(0, start), ...newLines, ...lines.slice(start + oldLines.length)].join("\n");
}
