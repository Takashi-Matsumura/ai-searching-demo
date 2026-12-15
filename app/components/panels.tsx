"use client";

import type { AgentEvent } from "@/lib/agent";
import type { RagEvent } from "@/lib/rag";
import type { ReactNode } from "react";
import { Answer, Linkify } from "./rich-text";

export type RunState = "idle" | "running" | "done" | "error";

const sec = (ms: number) => `${(ms / 1000).toFixed(1)}秒`;

// ─────────────────────────────────────────────────────────────
// 共通の枠
// ─────────────────────────────────────────────────────────────
function PanelShell(props: {
  accent: "amber" | "violet" | "emerald";
  title: string;
  subtitle: string;
  state: RunState;
  elapsed: number;
  children: ReactNode;
}) {
  const accent = {
    amber: { bar: "bg-amber-500", chip: "bg-amber-50 text-amber-800 ring-amber-200" },
    violet: { bar: "bg-violet-500", chip: "bg-violet-50 text-violet-800 ring-violet-200" },
    emerald: { bar: "bg-emerald-500", chip: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
  }[props.accent];
  return (
    <section className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white">
      <div className={`h-1 ${accent.bar}`} />
      <header className="flex items-start justify-between gap-3 border-b border-zinc-100 px-5 py-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">{props.title}</h2>
          <p className="text-sm text-zinc-500">{props.subtitle}</p>
        </div>
        {props.state !== "idle" && (
          <span className={`shrink-0 rounded-full px-2.5 py-1 font-mono text-xs ring-1 ${accent.chip}`}>
            {props.state === "running" ? "実行中 " : ""}
            {sec(props.elapsed)}
          </span>
        )}
      </header>
      <div className="flex-1 space-y-4 px-5 py-4">{props.children}</div>
    </section>
  );
}

function Pending({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 text-sm text-zinc-500">
      <span className="inline-block size-2 animate-pulse rounded-full bg-zinc-400" />
      {children}
    </div>
  );
}

function Stats({ items }: { items: [string, string][] }) {
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-zinc-200 bg-zinc-200 sm:grid-cols-4">
      {items.map(([k, v]) => (
        <div key={k} className="bg-zinc-50 px-3 py-2">
          <dt className="text-[11px] text-zinc-500">{k}</dt>
          <dd className="font-mono text-sm font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function FinalAnswer({ text }: { text: string }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-zinc-50/60 p-4">
      <p className="mb-2 text-xs font-medium text-zinc-500">回答</p>
      <Answer text={text} />
    </div>
  );
}

function ErrorBox({ message }: { message: string }) {
  return <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">エラー: {message}</p>;
}

// ─────────────────────────────────────────────────────────────
// RAG パネル: 決まった4段のパイプラインを上から順に通るだけ
// ─────────────────────────────────────────────────────────────
export function RagPanel({
  events,
  state,
  elapsed,
  model,
  tag,
}: {
  events: RagEvent[];
  state: RunState;
  elapsed: number;
  model: string;
  tag?: string;
}) {
  const index = events.find((e) => e.type === "index");
  const q = events.find((e) => e.type === "embed_query");
  const ret = events.find((e) => e.type === "retrieve");
  const fin = events.find((e) => e.type === "final");
  const err = events.find((e) => e.type === "error");
  const running = state === "running";

  return (
    <PanelShell
      accent="amber"
      title={`RAG${tag ? ` ${tag}` : ""}（ベクトル検索）`}
      subtitle={`埋め込み: ${model || "既定"} ／ 何を読むかは類似度の計算が決める`}
      state={state}
      elapsed={elapsed}
    >
      {state === "idle" && <Idle />}

      {state !== "idle" && (
        <ol className="space-y-4">
          <Step n={1} title="インデックス（事前準備）" done={!!index}>
            {index ? (
              <p className="text-sm text-zinc-600">
                {index.files}ファイルを約{index.chunkChars}文字ずつ（前後{index.overlapLines}行重複）に分割 →{" "}
                <b>{index.chunks}チャンク</b>をそれぞれ{index.dims}次元のベクトルに変換。
                <span className="text-zinc-400">
                  {index.cached ? "（作成済みのものを再利用）" : `（初回なので今作成: ${sec(index.ms)}）`}
                </span>
                {index.prefix && (
                  <span className="block text-xs text-zinc-400">
                    このモデルは質問の先頭に「{index.prefix.trim()}」（文書側にも専用の接頭辞）を付ける前提で学習されているため付けています
                  </span>
                )}
              </p>
            ) : (
              running && <Pending>資料をチャンクに分けてベクトル化しています…</Pending>
            )}
          </Step>

          <Step n={2} title="質問をベクトル化" done={!!q}>
            {q && (
              <p className="font-mono text-xs break-all text-zinc-500">
                [{q.preview.map((v) => v.toFixed(3)).join(", ")}, …]
                <span className="ml-1 font-sans text-zinc-400">（{sec(q.ms)}）</span>
              </p>
            )}
          </Step>

          <Step n={3} title={`類似度の高いチャンクを上位${ret?.topK ?? ""}件取得`} done={!!ret}>
            {ret && (
              <ul className="space-y-2">
                {ret.hits.map((h, i) => (
                  <li key={i} className="rounded-lg border border-zinc-200">
                    <details>
                      <summary className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm">
                        <span className="font-mono text-xs text-zinc-400">[{i + 1}]</span>
                        <span className="min-w-0 flex-1 font-mono text-xs break-all">
                          <Linkify text={`${h.path}:${h.startLine}-${h.endLine}`} />
                        </span>
                        <ScoreBar score={h.score} />
                      </summary>
                      <pre className="max-h-48 overflow-auto border-t border-zinc-100 bg-zinc-50 px-3 py-2 text-xs leading-5 whitespace-pre-wrap text-zinc-700">
                        {h.text}
                      </pre>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </Step>

          <Step n={4} title="断片をプロンプトに詰めて LLM が1回で回答" done={!!fin}>
            {!fin && ret && running && <Pending>LLM が回答を生成しています…</Pending>}
          </Step>
        </ol>
      )}

      {err && <ErrorBox message={err.message} />}
      {fin && (
        <>
          <FinalAnswer text={fin.answer} />
          <Stats
            items={[
              ["合計時間", sec(fin.ms)],
              ["LLM 呼び出し", "1回"],
              ["検索の実行", "1回"],
              ["トークン（入力/出力）", `${fin.usage.prompt_tokens}/${fin.usage.completion_tokens}`],
            ]}
          />
        </>
      )}
    </PanelShell>
  );
}

function ScoreBar({ score }: { score: number }) {
  return (
    <span className="flex shrink-0 items-center gap-2" title="コサイン類似度（1に近いほど似ている）">
      <span className="h-1.5 w-16 overflow-hidden rounded-full bg-zinc-100">
        <span className="block h-full bg-amber-500" style={{ width: `${Math.max(0, score) * 100}%` }} />
      </span>
      <span className="w-10 font-mono text-xs text-zinc-600">{score.toFixed(3)}</span>
    </span>
  );
}

function Step({ n, title, done, children }: { n: number; title: string; done: boolean; children?: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
          done ? "bg-amber-500 text-white" : "bg-zinc-100 text-zinc-400"
        }`}
      >
        {n}
      </span>
      <div className="min-w-0 flex-1 space-y-1.5">
        <p className={`text-sm font-medium ${done ? "" : "text-zinc-400"}`}>{title}</p>
        {children}
      </div>
    </li>
  );
}

// ─────────────────────────────────────────────────────────────
// Agentic パネル: 「考える → ツールを使う → 結果を読む」の繰り返しを時系列で表示
// ─────────────────────────────────────────────────────────────
export function AgentPanel({
  events,
  state,
  elapsed,
  variant,
  embedLabel,
}: {
  events: AgentEvent[];
  state: RunState;
  elapsed: number;
  variant: "grep" | "hybrid";
  embedLabel?: string;
}) {
  const hybrid = variant === "hybrid";
  const turns = events.filter((e) => e.type === "llm");
  const fin = events.find((e) => e.type === "final");
  const err = events.find((e) => e.type === "error");
  const lastTurn = turns.at(-1);
  const waitingForLlm =
    state === "running" &&
    (!lastTurn || events.filter((e) => e.type === "tool" && e.step === lastTurn.step).length === lastTurn.toolCalls.length);

  return (
    <PanelShell
      accent={hybrid ? "emerald" : "violet"}
      title={hybrid ? "ハイブリッド型エージェント" : "Agentic 検索（grep などのツール）"}
      subtitle={
        hybrid
          ? `grep に加えてベクトル検索（semantic_search）も道具として使える。埋め込み: ${embedLabel || "既定"}`
          : "AI が自分で検索語を考え、結果を見て次の一手を決める"
      }
      state={state}
      elapsed={elapsed}
    >
      {state === "idle" && <Idle />}

      <ol className="space-y-5">
        {turns.map((t) => {
          const tools = events.filter((e) => e.type === "tool" && e.step === t.step) as Extract<AgentEvent, { type: "tool" }>[];
          return (
            <li key={t.step} className="relative pl-8">
              <span
                className={`absolute top-0 left-0 flex size-6 items-center justify-center rounded-full text-xs font-semibold text-white ${
                  hybrid ? "bg-emerald-500" : "bg-violet-500"
                }`}
              >
                {t.step}
              </span>
              <p className="text-sm font-medium">
                {t.toolCalls.length ? `AI の判断: ツールを${t.toolCalls.length}つ使う` : "AI の判断: 十分に調べたので回答する"}
                <span className="ml-2 font-normal text-zinc-400">{sec(t.ms)}</span>
              </p>
              {t.reasoning && (
                <details className="mt-1.5 rounded-lg bg-violet-50/60 px-3 py-2 text-sm text-zinc-700">
                  <summary className="cursor-pointer text-xs font-medium text-violet-700">
                    AI の思考過程を見る
                  </summary>
                  <p className="mt-2 leading-6 whitespace-pre-wrap">{t.reasoning}</p>
                </details>
              )}
              <div className="mt-2 space-y-2">
                {t.toolCalls.map((c) => {
                  const r = tools.find((x) => x.id === c.id);
                  return <ToolCard key={c.id} name={c.name} args={c.args} result={r} />;
                })}
              </div>
            </li>
          );
        })}
      </ol>

      {waitingForLlm && <Pending>AI が次の一手を考えています…（ローカルLLMなので数秒〜数十秒かかります）</Pending>}
      {err && <ErrorBox message={err.message} />}
      {fin && (
        <>
          <FinalAnswer text={fin.answer} />
          <Stats
            items={[
              ["合計時間", sec(fin.ms)],
              ["LLM 呼び出し", `${fin.llmCalls}回`],
              ["ツール実行", `${fin.toolCalls}回`],
              ["トークン（入力/出力）", `${fin.usage.prompt_tokens}/${fin.usage.completion_tokens}`],
            ]}
          />
        </>
      )}
    </PanelShell>
  );
}

function ToolCard({
  name,
  args,
  result,
}: {
  name: string;
  args: string;
  result?: Extract<AgentEvent, { type: "tool" }>;
}) {
  const lines = result?.output.split("\n") ?? [];
  const preview = lines.slice(0, 8).join("\n");
  const zero = result?.hits === 0;
  const semantic = name === "semantic_search";
  return (
    <div className="overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-100">
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800 px-3 py-1.5 text-[11px] text-zinc-400">
        <span className="truncate font-mono" title={args}>
          {semantic && <span className="mr-1.5 rounded bg-amber-400/20 px-1 text-amber-300">ベクトル検索</span>}
          {name}({args})
        </span>
        {result?.hits !== undefined && (
          <span className={`shrink-0 rounded px-1.5 py-0.5 ${zero ? "bg-red-500/20 text-red-300" : "bg-emerald-500/20 text-emerald-300"}`}>
            {result.hits}件
          </span>
        )}
      </div>
      <pre className="overflow-x-auto px-3 py-2 font-mono text-xs leading-5 whitespace-pre-wrap">
        <span className="text-emerald-400">$ </span>
        {result?.command ?? "実行中…"}
      </pre>
      {result && (
        <div className="border-t border-zinc-800 bg-zinc-950/60 px-3 py-2 font-mono text-xs leading-5 text-zinc-300">
          {lines.length > 8 ? (
            <details>
              <summary className="cursor-pointer list-none whitespace-pre-wrap">
                <Linkify dark text={preview} />
                <span className="mt-1 block text-zinc-500">▸ 残り{lines.length - 8}行を表示</span>
              </summary>
              <span className="whitespace-pre-wrap">
                <Linkify dark text={lines.slice(8).join("\n")} />
              </span>
            </details>
          ) : (
            <span className="whitespace-pre-wrap">
              <Linkify dark text={result.output} />
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function Idle() {
  return <p className="py-8 text-center text-sm text-zinc-400">質問を入力して「比較する」を押してください</p>;
}
