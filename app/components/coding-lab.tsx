"use client";

import type { CodingEvent } from "@/lib/coding/agent";
import type { CodingTask } from "@/lib/coding/workspace";
import { useEffect, useRef, useState } from "react";
import { ModelSelect, StatusBar, useRun, type ModelInfo, type Status } from "./search-lab";

const sec = (ms: number) => `${(ms / 1000).toFixed(1)}秒`;

type LlmEvent = Extract<CodingEvent, { type: "llm" }>;
type ToolEvent = Extract<CodingEvent, { type: "tool" }>;
type FinalEvent = Extract<CodingEvent, { type: "final" }>;

export function CodingLab() {
  const [tasks, setTasks] = useState<CodingTask[]>([]);
  const [taskId, setTaskId] = useState("");
  const [status, setStatus] = useState<Status | null>(null);
  const [chatModel, setChatModel] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const { events, state, elapsed, run } = useRun<CodingEvent>("/api/coding");
  const running = state === "running";
  const chatModels = status?.models.filter((m) => m.kind === "chat") ?? [];
  const task = tasks.find((t) => t.id === taskId);

  useEffect(() => {
    fetch("/api/coding/tasks")
      .then((r) => r.json())
      .then((t: CodingTask[]) => {
        setTasks(t);
        setTaskId(t[0]?.id ?? "");
      });
    fetch("/api/status")
      .then((r) => r.json())
      .then((s: Status) => {
        setStatus(s);
        const chats = s.models.filter((m) => m.kind === "chat");
        const pick = (list: ModelInfo[], def: string | null) =>
          (list.find((m) => m.key === def) ?? list.find((m) => m.loaded) ?? list[0])?.key ?? "";
        setChatModel(pick(chats, s.defaultChat));
      })
      .catch(() => setStatus({ providers: [], models: [], defaultChat: null, defaultEmbed: null }));
  }, []);

  const start = () => {
    if (!taskId || running) return;
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    void run({ taskId, chatModel }, ac.signal);
  };

  // ステップ番号ごとに「LLM の応答」と「そのツール実行結果」をまとめる
  const steps = events
    .filter((e): e is LlmEvent => e.type === "llm")
    .map((llm) => ({ llm, tools: events.filter((e): e is ToolEvent => e.type === "tool" && e.step === llm.step) }));
  const final = events.find((e): e is FinalEvent => e.type === "final");
  const error = events.find((e) => e.type === "error") as Extract<CodingEvent, { type: "error" }> | undefined;

  return (
    <section className="space-y-5">
      <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5">
        <StatusBar status={status} />
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <label className="flex min-w-0 items-center gap-2">
            <span className="shrink-0">課題</span>
            <select
              value={taskId}
              onChange={(e) => setTaskId(e.target.value)}
              disabled={running}
              className="min-w-0 flex-1 rounded-md border border-zinc-300 px-2 py-1"
            >
              {tasks.map((t) => (
                <option key={t.id} value={t.id}>
                  [{t.kind}] {t.title}
                </option>
              ))}
            </select>
          </label>
          <ModelSelect label="モデル" value={chatModel} onChange={setChatModel} models={chatModels} />
        </div>
        {task && (
          <p className="rounded-lg bg-zinc-50 px-4 py-3 text-sm leading-6 text-zinc-700">
            <span className="mr-2 text-xs font-medium text-zinc-500">AI への指示</span>
            {task.instruction}
          </p>
        )}
        <div className="flex items-center gap-3">
          <button
            onClick={start}
            disabled={running || !taskId || !chatModel}
            className="rounded-lg bg-zinc-900 px-5 py-2 text-sm font-medium text-white disabled:opacity-40"
          >
            {running ? "実行中…" : "AI に修正させる"}
          </button>
          {running && (
            <button onClick={() => abortRef.current?.abort()} className="text-sm text-zinc-500 underline">
              中止
            </button>
          )}
          {state !== "idle" && <span className="font-mono text-xs text-zinc-500">{sec(elapsed)}</span>}
        </div>
      </div>

      {final && <Verdict final={final} />}

      <ol className="space-y-4">
        {steps.map(({ llm, tools }) => (
          <li key={llm.step} className="space-y-2">
            <div className="flex items-baseline gap-2 text-xs text-zinc-500">
              <span className="rounded bg-zinc-200 px-1.5 py-0.5 font-mono text-zinc-700">ターン {llm.step}</span>
              <span>
                LLM {sec(llm.ms)}・入力 {llm.usage.prompt_tokens.toLocaleString()} / 出力 {llm.usage.completion_tokens.toLocaleString()} トークン
              </span>
              {llm.truncated && (
                <span className="rounded bg-red-100 px-1.5 py-0.5 text-red-700">出力の上限で打ち切り（生成が止まらなかった）</span>
              )}
            </div>
            {llm.reasoning && (
              <details className="rounded-lg bg-zinc-50 px-3 py-2 text-xs text-zinc-500">
                <summary className="cursor-pointer">思考過程（{llm.reasoning.length}文字）</summary>
                <p className="mt-2 leading-5 whitespace-pre-wrap">{llm.reasoning}</p>
              </details>
            )}
            {llm.content && (
              <p className="text-sm leading-6 whitespace-pre-wrap text-zinc-800">{llm.content}</p>
            )}
            {llm.toolCalls.map((c) => (
              <ToolCard key={c.id} name={c.name} args={c.args} result={tools.find((t) => t.id === c.id)} />
            ))}
          </li>
        ))}
        {running && (
          <li className="flex items-center gap-2 text-sm text-zinc-500">
            <span className="inline-block size-2 animate-pulse rounded-full bg-zinc-400" />
            {steps.length === 0 ? "準備中…" : "AI が考えています…"}
          </li>
        )}
      </ol>
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">エラー: {error.message}</p>}
    </section>
  );
}

/** 最終結果。AI の自己申告（報告文）と、プログラムが流し直したテスト結果を並べて見せる */
function Verdict({ final }: { final: FinalEvent }) {
  const ok = final.verified.passed;
  return (
    <div className={`overflow-hidden rounded-xl border ${ok ? "border-emerald-300" : "border-red-300"} bg-white`}>
      <div className={`flex flex-wrap items-center gap-3 px-5 py-3 ${ok ? "bg-emerald-50" : "bg-red-50"}`}>
        <span className={`text-lg font-semibold ${ok ? "text-emerald-800" : "text-red-800"}`}>
          {ok ? "✓ 成功" : "✗ 失敗"}
        </span>
        <span className="text-sm text-zinc-600">
          プログラム側でテストを流し直した結果：成功 {final.verified.pass} / 失敗 {final.verified.fail}
          {final.testsTouched && "（テストファイルが書き換えられたため失敗扱い）"}
        </span>
      </div>
      <dl className="grid grid-cols-2 gap-px bg-zinc-200 sm:grid-cols-4">
        {(
          [
            ["ターン数", String(final.steps)],
            ["ツール実行", `${final.toolCalls}回`],
            ["入力トークン（累計）", final.usage.prompt_tokens.toLocaleString()],
            ["時間", sec(final.ms)],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="bg-zinc-50 px-4 py-2">
            <dt className="text-[11px] text-zinc-500">{k}</dt>
            <dd className="font-mono text-sm font-medium">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="px-5 py-4">
        <p className="mb-1 text-xs font-medium text-zinc-500">AI の完了報告（自己申告）</p>
        <p className="text-sm leading-6 whitespace-pre-wrap">{final.report}</p>
      </div>
    </div>
  );
}

const TOOL_STYLE: Record<string, { label: string; cls: string }> = {
  list_files: { label: "読む", cls: "bg-sky-400/20 text-sky-300" },
  read_file: { label: "読む", cls: "bg-sky-400/20 text-sky-300" },
  grep: { label: "読む", cls: "bg-sky-400/20 text-sky-300" },
  edit_file: { label: "書く", cls: "bg-amber-400/20 text-amber-300" },
  write_file: { label: "書く", cls: "bg-amber-400/20 text-amber-300" },
  run_tests: { label: "確かめる", cls: "bg-violet-400/20 text-violet-300" },
};

function ToolCard({ name, args, result }: { name: string; args: string; result?: ToolEvent }) {
  const style = TOOL_STYLE[name] ?? { label: "?", cls: "bg-zinc-700 text-zinc-300" };
  const failed = result?.output.startsWith("エラー");
  const lines = result?.output.split("\n") ?? [];
  return (
    <div className="ml-4 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-100">
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800 px-3 py-1.5 text-[11px] text-zinc-400">
        <span className="truncate font-mono" title={args}>
          <span className={`mr-1.5 rounded px-1 ${style.cls}`}>{style.label}</span>
          {name}
        </span>
        {result?.tests && (
          <span
            className={`shrink-0 rounded px-1.5 py-0.5 ${result.tests.passed ? "bg-emerald-500/20 text-emerald-300" : "bg-red-500/20 text-red-300"}`}
          >
            成功 {result.tests.pass} / 失敗 {result.tests.fail}
          </span>
        )}
        {failed && <span className="shrink-0 rounded bg-red-500/20 px-1.5 py-0.5 text-red-300">失敗</span>}
      </div>
      <pre className="overflow-x-auto px-3 py-2 font-mono text-xs leading-5 whitespace-pre-wrap">
        <span className="text-emerald-400">$ </span>
        {result?.command ?? "実行中…"}
      </pre>
      {result?.diff ? (
        <Diff before={result.diff.before} after={result.diff.after} />
      ) : failed && name === "edit_file" ? (
        <EditFailure args={args} message={result!.output} />
      ) : (
        result && (
          <details className="border-t border-zinc-800 bg-zinc-950/60 px-3 py-2 font-mono text-xs leading-5 text-zinc-300">
            <summary className="cursor-pointer list-none whitespace-pre-wrap">
              {lines.slice(0, 6).join("\n")}
              {lines.length > 6 && <span className="mt-1 block text-zinc-500">▸ 残り{lines.length - 6}行を表示</span>}
            </summary>
            <span className="whitespace-pre-wrap">{lines.slice(6).join("\n")}</span>
          </details>
        )
      )}
    </div>
  );
}

/** edit_file が失敗したとき、AI が指定した old_text を空白を可視化して見せる（インデントのずれに気づけるように） */
function EditFailure({ args, message }: { args: string; message: string }) {
  let oldText = "";
  try {
    oldText = String(JSON.parse(args).old_text ?? "");
  } catch {}
  return (
    <div className="space-y-2 border-t border-zinc-800 bg-zinc-950/60 px-3 py-2 font-mono text-xs leading-5">
      <p className="text-red-300">{message}</p>
      {oldText && (
        <>
          <p className="text-zinc-500">AI が指定した old_text（· は空白）</p>
          <pre className="overflow-x-auto whitespace-pre text-zinc-300">{oldText.replace(/ /g, "·")}</pre>
        </>
      )}
    </div>
  );
}

/** 行単位の差分（LCS）。変更箇所の前後2行だけを表示する */
function Diff({ before, after }: { before: string; after: string }) {
  const rows = diffLines(before.split("\n"), after.split("\n"));
  const near = rows.map((_, i) => rows.slice(Math.max(0, i - 2), i + 3).some((r) => r.op !== " "));
  return (
    <div className="overflow-x-auto border-t border-zinc-800 bg-zinc-950/60 py-1 font-mono text-xs leading-5">
      {rows.map((r, i) =>
        near[i] ? (
          <div
            key={i}
            className={`px-3 whitespace-pre ${r.op === "+" ? "bg-emerald-500/15 text-emerald-200" : r.op === "-" ? "bg-red-500/15 text-red-200" : "text-zinc-500"}`}
          >
            {r.op} {r.text}
          </div>
        ) : near[i - 1] ? (
          <div key={i} className="px-3 text-zinc-600">
            ⋯
          </div>
        ) : null,
      )}
    </div>
  );
}

function diffLines(a: string[], b: string[]): { op: " " | "-" | "+"; text: string }[] {
  const dp = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: { op: " " | "-" | "+"; text: string }[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ op: " ", text: a[i++] });
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ op: "-", text: a[i++] });
    else out.push({ op: "+", text: b[j++] });
  }
  while (i < a.length) out.push({ op: "-", text: a[i++] });
  while (j < b.length) out.push({ op: "+", text: b[j++] });
  return out;
}
