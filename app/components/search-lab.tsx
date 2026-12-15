"use client";

import type { AgentEvent } from "@/lib/agent";
import { PRESETS } from "@/lib/presets";
import type { RagEvent } from "@/lib/rag";
import { useCallback, useEffect, useRef, useState } from "react";
import { FileViewer, type ViewerState } from "./file-viewer";
import { RetrievalEval } from "./retrieval-eval";
import { AgentPanel, RagPanel, type RunState } from "./panels";
import { FileOpenerContext } from "./rich-text";

export type ModelInfo = {
  key: string;
  providerId: string;
  providerLabel: string;
  id: string;
  name: string;
  kind: "chat" | "embedding";
  loaded: boolean;
};
export type Status = {
  providers: { id: string; label: string; baseUrl: string; online: boolean }[];
  models: ModelInfo[];
  defaultChat: string | null;
  defaultEmbed: string | null;
};

/** NDJSON（1行1イベント）のレスポンスを読みながら onEvent を呼ぶ */
export async function streamEvents<T>(url: string, body: unknown, signal: AbortSignal, onEvent: (e: T) => void) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const l of lines) if (l.trim()) onEvent(JSON.parse(l) as T);
  }
}

export function useRun<T extends { type: string }>(url: string) {
  const [events, setEvents] = useState<T[]>([]);
  const [state, setState] = useState<RunState>("idle");
  const [elapsed, setElapsed] = useState(0);

  const run = useCallback(
    async (body: unknown, signal: AbortSignal) => {
      setEvents([]);
      setState("running");
      setElapsed(0);
      const t0 = performance.now();
      const timer = setInterval(() => setElapsed(performance.now() - t0), 100);
      let failed = false;
      try {
        await streamEvents<T>(url, body, signal, (e) => {
          if (e.type === "error") failed = true;
          setEvents((prev) => [...prev, e]);
        });
      } catch (e) {
        if (signal.aborted) return;
        failed = true;
        setEvents((prev) => [...prev, { type: "error", message: (e as Error).message } as unknown as T]);
      } finally {
        clearInterval(timer);
        setElapsed(performance.now() - t0);
        setState(signal.aborted ? "idle" : failed ? "error" : "done");
      }
    },
    [url],
  );
  return { events, state, elapsed, run };
}

export function SearchLab() {
  const [question, setQuestion] = useState(PRESETS[0].question);
  const [presetIdx, setPresetIdx] = useState<number | null>(0);
  const [topK, setTopK] = useState(4);
  const [mode, setMode] = useState<"parallel" | "sequential">("sequential");
  const [status, setStatus] = useState<Status | null>(null);
  const [viewer, setViewer] = useState<ViewerState>(null);
  const abortRef = useRef<AbortController | null>(null);

  // チャットモデルは全方式で共通（公平に比べるため）。埋め込みは RAG A / B とハイブリッドで使う
  const [chatModel, setChatModel] = useState("");
  const [embedA, setEmbedA] = useState("");
  const [embedB, setEmbedB] = useState("");
  const [enabled, setEnabled] = useState({ rag: true, agent: true, hybrid: true });

  const rag = useRun<RagEvent>("/api/rag");
  const ragB = useRun<RagEvent>("/api/rag");
  const agent = useRun<AgentEvent>("/api/agentic");
  const hybrid = useRun<AgentEvent>("/api/agentic");
  const running = [rag, ragB, agent, hybrid].some((r) => r.state === "running");
  const chatModels = status?.models.filter((m) => m.kind === "chat") ?? [];
  const embedModels = status?.models.filter((m) => m.kind === "embedding") ?? [];

  useEffect(() => {
    fetch("/api/status")
      .then((r) => r.json())
      .then((s: Status) => {
        setStatus(s);
        const chats = s.models.filter((m) => m.kind === "chat");
        const embeds = s.models.filter((m) => m.kind === "embedding");
        const pick = (list: ModelInfo[], def: string | null) =>
          (list.find((m) => m.key === def) ?? list.find((m) => m.loaded) ?? list[0])?.key ?? "";
        setChatModel(pick(chats, s.defaultChat));
        setEmbedA(pick(embeds, s.defaultEmbed));
      })
      .catch(() => setStatus({ providers: [], models: [], defaultChat: null, defaultEmbed: null }));
  }, []);

  const start = async () => {
    const q = question.trim();
    if (!q || running) return;
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    const common = { question: q, topK, chatModel };
    const jobs = [
      ...(enabled.rag ? [() => rag.run({ ...common, embedModel: embedA }, ac.signal)] : []),
      ...(enabled.rag && embedB ? [() => ragB.run({ ...common, embedModel: embedB }, ac.signal)] : []),
      ...(enabled.agent ? [() => agent.run(common, ac.signal)] : []),
      ...(enabled.hybrid ? [() => hybrid.run({ ...common, embedModel: embedA, hybrid: true }, ac.signal)] : []),
    ];
    if (mode === "parallel") {
      await Promise.all(jobs.map((j) => j()));
    } else {
      // ローカルLLMは同時に1件ずつしか処理できないことが多いので、既定は順番に実行（時間を公平に比べるため）
      for (const j of jobs) {
        if (ac.signal.aborted) break;
        await j();
      }
    }
  };

  const openFile = useCallback(async (path: string, s?: number, e?: number) => {
    setViewer({ path, start: s, end: e });
    try {
      const res = await fetch(`/api/file?path=${encodeURIComponent(path)}`);
      const json = await res.json();
      setViewer((v) => (v?.path === path ? { ...v, text: json.text, error: json.error } : v));
    } catch (err) {
      setViewer((v) => (v?.path === path ? { ...v, error: (err as Error).message } : v));
    }
  }, []);
  const closeViewer = useCallback(() => setViewer(null), []);

  const preset = presetIdx !== null ? PRESETS[presetIdx] : null;
  const label = (key: string) => {
    const m = status?.models.find((x) => x.key === key);
    return m ? `${m.name}（${m.providerLabel}）` : "";
  };

  return (
    <FileOpenerContext.Provider value={openFile}>
      <section id="lab" className="space-y-5">
        <StatusBar status={status} />

        <div className="rounded-xl border border-zinc-200 bg-white p-5">
          <p className="mb-3 text-sm font-medium text-zinc-700">質問を選ぶ（それぞれ違う「検索の難しさ」を仕込んであります）</p>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p, i) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setPresetIdx(i);
                  setQuestion(p.question);
                }}
                className={`rounded-full px-3 py-1.5 text-sm ring-1 transition-colors ${
                  presetIdx === i
                    ? "bg-zinc-900 text-white ring-zinc-900"
                    : "bg-white text-zinc-700 ring-zinc-200 hover:bg-zinc-50"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <form
            className="mt-4 flex flex-col gap-3 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              void start();
            }}
          >
            <input
              value={question}
              onChange={(e) => {
                setQuestion(e.target.value);
                const idx = PRESETS.findIndex((p) => p.question === e.target.value);
                setPresetIdx(idx >= 0 ? idx : null);
              }}
              placeholder="社内資料について質問…"
              className="min-w-0 flex-1 rounded-lg border border-zinc-300 px-4 py-2.5 text-[15px] outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10"
            />
            {running ? (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="rounded-lg border border-zinc-300 px-5 py-2.5 text-sm font-medium hover:bg-zinc-50"
              >
                中止
              </button>
            ) : (
              <button
                type="submit"
                disabled={!question.trim() || !chatModel || !Object.values(enabled).some(Boolean)}
                className="rounded-lg bg-zinc-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-40"
              >
                比較する
              </button>
            )}
          </form>

          <div className="mt-4 grid gap-x-6 gap-y-2 text-sm text-zinc-600 md:grid-cols-2">
            <ModelSelect label="チャットモデル（全方式共通）" value={chatModel} onChange={setChatModel} models={chatModels} />
            <ModelSelect label="埋め込み（RAG A・ハイブリッド）" value={embedA} onChange={setEmbedA} models={embedModels} />
            <ModelSelect label="埋め込み（RAG B・比較用）" value={embedB} onChange={setEmbedB} models={embedModels} allowNone />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <label className="flex items-center gap-2">
                k
                <select
                  value={topK}
                  onChange={(e) => setTopK(Number(e.target.value))}
                  className="rounded-md border border-zinc-300 px-2 py-1"
                >
                  {[1, 2, 3, 4, 6, 8, 10].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as typeof mode)}
                className="rounded-md border border-zinc-300 px-2 py-1"
                aria-label="実行方法"
              >
                <option value="sequential">順番に実行（時間を公平に比較）</option>
                <option value="parallel">同時に実行</option>
              </select>
            </div>
          </div>
          <fieldset className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-zinc-600">
            <legend className="sr-only">実行する方式</legend>
            <span>実行する方式:</span>
            {(
              [
                ["rag", "RAG"],
                ["agent", "Agentic（grep）"],
                ["hybrid", "ハイブリッド"],
              ] as const
            ).map(([k, name]) => (
              <label key={k} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={enabled[k]}
                  onChange={(e) => setEnabled((v) => ({ ...v, [k]: e.target.checked }))}
                />
                {name}
              </label>
            ))}
          </fieldset>

          {preset && (
            <div className="mt-4 rounded-lg bg-sky-50 px-4 py-3 text-sm leading-6 text-sky-950">
              <span className="font-semibold">観察ポイント: </span>
              {preset.point}
            </div>
          )}
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          {enabled.rag && (
            <RagPanel events={rag.events} state={rag.state} elapsed={rag.elapsed} model={label(embedA)} tag={embedB ? "A" : undefined} />
          )}
          {enabled.rag && embedB && (
            <RagPanel events={ragB.events} state={ragB.state} elapsed={ragB.elapsed} model={label(embedB)} tag="B" />
          )}
          {enabled.agent && <AgentPanel events={agent.events} state={agent.state} elapsed={agent.elapsed} variant="grep" />}
          {enabled.hybrid && (
            <AgentPanel
              events={hybrid.events}
              state={hybrid.state}
              elapsed={hybrid.elapsed}
              variant="hybrid"
              embedLabel={label(embedA)}
            />
          )}
        </div>

        <p className="text-xs text-zinc-500">
          回答や検索結果の中の <span className="text-sky-700 underline">ファイル名:行番号</span>{" "}
          をクリックすると、元の資料を開いて該当行を確認できます。
        </p>

        <RetrievalEval models={embedModels} topK={topK} />
      </section>
      <FileViewer state={viewer} onClose={closeViewer} />
    </FileOpenerContext.Provider>
  );
}

export function StatusBar({ status }: { status: Status | null }) {
  if (!status) return <p className="text-sm text-zinc-400">LLM サーバへの接続を確認中…</p>;
  if (!status.providers.some((p) => p.online))
    return (
      <div className="rounded-lg bg-red-50 p-4 text-sm text-red-800">
        どの LLM サーバにも接続できません。LM Studio（<code>lms server start</code>）か llama.cpp（<code>llama-server</code>
        ）を起動し、<code>.env.local</code> の <code>LLM_PROVIDERS</code> を確認してください。
      </div>
    );
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-500">
      {status.providers.map((p) => {
        const n = status.models.filter((m) => m.providerId === p.id).length;
        return (
          <span key={p.id} className="flex items-center gap-1.5" title={p.baseUrl}>
            <span className={`size-2 rounded-full ${p.online ? "bg-emerald-500" : "bg-zinc-300"}`} />
            {p.label}
            <span className="text-zinc-400">{p.online ? `${n}モデル` : "停止中"}</span>
          </span>
        );
      })}
    </div>
  );
}

export function ModelSelect(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  models: ModelInfo[];
  allowNone?: boolean;
}) {
  // プロバイダごとにグループ分けして表示する
  const groups = [...new Set(props.models.map((m) => m.providerLabel))];
  return (
    <label className="flex min-w-0 items-center gap-2">
      <span className="shrink-0">{props.label}</span>
      <select
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        className="min-w-0 flex-1 rounded-md border border-zinc-300 px-2 py-1"
      >
        {props.allowNone && <option value="">なし</option>}
        {groups.map((g) => (
          <optgroup key={g} label={g}>
            {props.models
              .filter((m) => m.providerLabel === g)
              .map((m) => (
                <option key={m.key} value={m.key}>
                  {m.name}
                  {m.loaded ? "" : "（未ロード）"}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}
