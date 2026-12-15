import { execFile } from "node:child_process";
import { CORPUS_DIR, listFiles, readText, resolveInCorpus, resolveInCorpusReal, toRel } from "./corpus";
import type { ToolDefinition } from "./llm";
import type { ModelRef } from "./providers";
import { getIndex, retrieve } from "./rag";

// ─────────────────────────────────────────────────────────────
// AI に渡す「道具」の定義。
// AI はこの説明文（description）と引数の型だけを見て、どの道具をどう使うか自分で決める。
// ─────────────────────────────────────────────────────────────
export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "list_files",
      description:
        "フォルダ内のファイル一覧を返す（`find` / `rg --files` 相当）。最初に全体像を掴むのに使う。",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "検索対象フォルダからの相対パス。省略時はルート" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "grep",
      description:
        "ファイルの中身を正規表現で検索し、一致した行を `ファイル:行番号:内容` 形式で返す（ripgrep を使用）。" +
        "固有名詞・エラーコード・変数名などの完全一致に強い。0件なら別の言い回しや類義語で再検索すること。" +
        "複数の候補語は `在宅|テレワーク|リモート` のように | でつなげて一度に検索できる。",
      parameters: {
        type: "object",
        properties: {
          pattern: { type: "string", description: "検索する正規表現" },
          path: { type: "string", description: "検索するフォルダまたはファイル（相対パス）。省略時は全体" },
          ignore_case: { type: "boolean", description: "大文字小文字を区別しない" },
          context_lines: { type: "integer", description: "一致行の前後に表示する行数（0〜3）" },
        },
        required: ["pattern"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_file",
      description:
        "ファイルを行番号付きで読む。grep で当たりをつけたファイルの前後の文脈を確認するのに使う。",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "ファイルの相対パス" },
          start_line: { type: "integer", description: "開始行（1始まり、省略時は1）" },
          end_line: { type: "integer", description: "終了行（省略時は開始行から200行）" },
        },
        required: ["path"],
      },
    },
  },
];

/**
 * ハイブリッド型エージェントだけが持つ追加ツール。RAG の「検索」部分をそのまま道具にしたもの。
 * grep が文字列の一致で探すのに対し、こちらは意味の近さで探す。
 */
export const SEMANTIC_SEARCH_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "semantic_search",
    description:
      "ベクトル検索（意味の近さによる検索）。質問や探したい内容を自然文で渡すと、意味が近い資料の断片を `ファイル:開始行-終了行` とスコア付きで返す。" +
      "資料での言い回しが分からないとき（例: テレワーク→在宅勤務）や、概念・話題で探したいときに使う。" +
      "エラーコードや変数名などの完全一致や、該当箇所をすべて列挙したいときは grep の方が確実。",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "探したい内容を表す自然文" },
        top_k: { type: "integer", description: "返す断片の数（1〜8、省略時は4）" },
      },
      required: ["query"],
    },
  },
};

export type ToolContext = { embed?: ModelRef; signal?: AbortSignal };

export type ToolResult = {
  /** 人間向けに表示する、等価なシェルコマンド */
  command: string;
  /** AI に返す結果テキスト */
  output: string;
  /** grep の一致件数など */
  hits?: number;
};

const MAX_OUTPUT_CHARS = 6000;

function truncate(s: string) {
  if (s.length <= MAX_OUTPUT_CHARS) return s;
  return s.slice(0, MAX_OUTPUT_CHARS) + `\n…（出力が長いため ${s.length - MAX_OUTPUT_CHARS} 文字を省略）`;
}

function shellQuote(s: string) {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

export async function runTool(name: string, rawArgs: string, ctx: ToolContext = {}): Promise<ToolResult> {
  let args: Record<string, unknown>;
  try {
    args = rawArgs ? JSON.parse(rawArgs) : {};
  } catch {
    return { command: `${name} ${rawArgs}`, output: `エラー: 引数が JSON として読めません: ${rawArgs}` };
  }
  try {
    switch (name) {
      case "list_files":
        return await listFilesTool(args.path as string | undefined);
      case "grep":
        return await grepTool(args);
      case "read_file":
        return await readFileTool(args);
      case "semantic_search":
        if (!ctx.embed) return { command: name, output: "エラー: このエージェントは semantic_search を使えません" };
        return await semanticSearchTool(args, ctx.embed, ctx.signal);
      default:
        return { command: name, output: `エラー: 未知のツール ${name}` };
    }
  } catch (e) {
    return { command: name, output: `エラー: ${(e as Error).message}` };
  }
}

async function listFilesTool(rel?: string): Promise<ToolResult> {
  const abs = await resolveInCorpusReal(rel);
  const files = (await listFiles(abs)).map(toRel);
  return {
    command: `rg --files ${toRel(abs)}`,
    output: files.length ? files.join("\n") : "（ファイルなし）",
    hits: files.length,
  };
}

async function grepTool(args: Record<string, unknown>): Promise<ToolResult> {
  const pattern = String(args.pattern ?? "");
  if (!pattern) throw new Error("pattern が空です");
  // rg は引数で直接渡されたシンボリックリンクは辿るので、実体パスでも範囲を確認する（-L は付けない）
  const target = toRel(await resolveInCorpusReal(args.path as string | undefined));
  const ctx = Math.max(0, Math.min(3, Number(args.context_lines ?? 0) || 0));

  // シェルを介さず execFile で起動し、パターンは -e で渡す（コマンドインジェクション対策）
  const rgArgs = ["-n", "--no-heading", "--color", "never", "-m", "30"];
  if (args.ignore_case) rgArgs.push("-i");
  if (ctx) rgArgs.push("-C", String(ctx));
  // パスは必ず渡す（省略すると rg は標準入力を読みに行ってしまう）
  rgArgs.push("-e", pattern, "--", target);

  const command = `rg ${rgArgs.map((a) => (/^[\w.\/-]+$/.test(a) ? a : shellQuote(a))).join(" ")}`;
  const { stdout, stderr, code } = await runProcess("rg", rgArgs);
  if (code === 1) return { command, output: "一致なし（0件）", hits: 0 };
  if (code !== 0) return { command, output: `エラー: ${stderr.trim() || `rg の終了コード ${code}`}` };
  const out = stdout.trimEnd().replace(/^\.\//gm, "");
  const lines = out.split("\n");
  // `ファイル:行番号:` の形の行だけを一致件数として数える（-C の文脈行は `-` 区切り）
  const hits = lines.filter((l) => /^[^:]+:\d+:/.test(l)).length;
  return { command, output: truncate(out), hits };
}

async function readFileTool(args: Record<string, unknown>): Promise<ToolResult> {
  const abs = resolveInCorpus(String(args.path ?? ""));
  const lines = (await readText(abs)).split("\n");
  const start = Math.max(1, Number(args.start_line ?? 1) || 1);
  const end = Math.min(lines.length, Number(args.end_line ?? start + 199) || start + 199);
  const body = lines
    .slice(start - 1, end)
    .map((l, i) => `${String(start + i).padStart(4)}  ${l}`)
    .join("\n");
  return {
    command: `sed -n '${start},${end}p' ${toRel(abs)}`,
    output: truncate(`${toRel(abs)}（${lines.length}行中 ${start}〜${end}行）\n${body}`),
  };
}

function runProcess(cmd: string, args: string[]) {
  return new Promise<{ stdout: string; stderr: string; code: number }>((resolve, reject) => {
    execFile(cmd, args, { cwd: CORPUS_DIR, maxBuffer: 4 * 1024 * 1024, timeout: 10_000 }, (err, stdout, stderr) => {
      if (err && (err as NodeJS.ErrnoException).code === "ENOENT") {
        reject(new Error("ripgrep (rg) が見つかりません。`brew install ripgrep` でインストールしてください"));
        return;
      }
      const code = err ? (typeof err.code === "number" ? err.code : 2) : 0;
      resolve({ stdout, stderr, code });
    });
  });
}

async function semanticSearchTool(args: Record<string, unknown>, ref: ModelRef, signal?: AbortSignal): Promise<ToolResult> {
  const query = String(args.query ?? "").trim();
  if (!query) throw new Error("query が空です");
  const k = Math.max(1, Math.min(8, Number(args.top_k ?? 4) || 4));
  const { index } = await getIndex(ref);
  const { hits } = await retrieve(index, ref, query, k, signal);
  const output = hits
    .map((h) => `[${h.score.toFixed(3)}] ${h.path}:${h.startLine}-${h.endLine}\n${h.text}`)
    .join("\n\n---\n\n");
  return {
    command: `vector-search --top-k ${k} ${shellQuote(query)}   # ${ref.model.split("/").pop()}`,
    output: truncate(output),
    hits: hits.length,
  };
}
