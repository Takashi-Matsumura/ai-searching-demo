"use client";

import type { AgentEvent } from "@/lib/agent";
import { PRESETS } from "@/lib/presets";
import type { RagEvent } from "@/lib/rag";
import { useCallback, useEffect, useRef, useState } from "react";
import { FileViewer, type ViewerState } from "./file-viewer";
import { RetrievalEval } from "./retrieval-eval";
import { AgentPanel, RagPanel, type RunState } from "./panels";
import { Answer, FileOpenerContext } from "./rich-text";

type EmbedModel = { id: string; loaded: boolean };
type Status = {
  ok: boolean;
  chatModel: string;
  embedModel: string;
  chatAvailable?: boolean;
  embedAvailable?: boolean;
  embedModels: EmbedModel[];
};

/** NDJSON（1行1イベント）のレスポンスを読みながら onEvent を呼ぶ */
async function streamEvents<T>(url: string, body: unknown, signal: AbortSignal, onEvent: (e: T) => void) {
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

function useRun<T extends { type: string }>(url: string) {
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

  // RAG は埋め込みモデルを変えて2つまで並べられる（B は任意）
  const [embedA, setEmbedA] = useState("");
  const [embedB, setEmbedB] = useState("");
  const rag = useRun<RagEvent>("/api/rag");
  const ragB = useRun<RagEvent>("/api/rag");
  const agent = useRun<AgentEvent>("/api/agentic");
  const running = rag.state === "running" || ragB.state === "running" || agent.state === "running";
  const embedModels = status?.embedModels ?? [];

  useEffect(() => {
    fetch("/api/status")
      .then((r) => r.json())
      .then((s: Status) => {
        setStatus(s);
        setEmbedA(s.embedModel);
        // 既定以外の埋め込みモデルがあれば、比較用として B に入れておく
        setEmbedB(s.embedModels.find((m) => m.id !== s.embedModel)?.id ?? "");
      })
      .catch(() => setStatus({ ok: false, chatModel: "?", embedModel: "?", embedModels: [] }));
  }, []);

  const start = async () => {
    const q = question.trim();
    if (!q || running) return;
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    const jobs = [
      () => rag.run({ question: q, topK, embedModel: embedA || undefined }, ac.signal),
      ...(embedB ? [() => ragB.run({ question: q, topK, embedModel: embedB }, ac.signal)] : []),
      () => agent.run({ question: q }, ac.signal),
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
                disabled={!question.trim()}
                className="rounded-lg bg-zinc-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-40"
              >
                比較する
              </button>
            )}
          </form>

          <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-zinc-600">
            <ModelSelect label="RAG A の埋め込み" value={embedA} onChange={setEmbedA} models={embedModels} />
            <ModelSelect label="RAG B の埋め込み" value={embedB} onChange={setEmbedB} models={embedModels} allowNone />
            <label className="flex items-center gap-2">
              RAG の取得件数 k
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
            <label className="flex items-center gap-2">
              実行方法
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as typeof mode)}
                className="rounded-md border border-zinc-300 px-2 py-1"
              >
                <option value="sequential">順番に（時間を公平に比較）</option>
                <option value="parallel">同時に</option>
              </select>
            </label>
          </div>

          {preset && (
            <div className="mt-4 rounded-lg bg-sky-50 px-4 py-3 text-sm leading-6 text-sky-950">
              <span className="font-semibold">観察ポイント: </span>
              {preset.point}
            </div>
          )}
        </div>

        <div className={`grid gap-5 lg:grid-cols-2 ${embedB ? "xl:grid-cols-3" : ""}`}>
          <RagPanel events={rag.events} state={rag.state} elapsed={rag.elapsed} model={embedA} tag={embedB ? "A" : undefined} />
          {embedB && <RagPanel events={ragB.events} state={ragB.state} elapsed={ragB.elapsed} model={embedB} tag="B" />}
          <AgentPanel events={agent.events} state={agent.state} elapsed={agent.elapsed} />
        </div>

        <p className="text-xs text-zinc-500">
          回答や検索結果の中の <span className="text-sky-700 underline">ファイル名:行番号</span>{" "}
          をクリックすると、元の資料を開いて該当行を確認できます。
        </p>

        <RetrievalEval models={embedModels.map((m) => m.id)} topK={topK} />
      </section>
      <FileViewer state={viewer} onClose={closeViewer} />
    </FileOpenerContext.Provider>
  );
}

function StatusBar({ status }: { status: Status | null }) {
  if (!status) return <p className="text-sm text-zinc-400">LM Studio への接続を確認中…</p>;
  if (!status.ok)
    return (
      <div className="rounded-lg bg-red-50 p-4 text-sm text-red-800">
        <Answer
          text={
            "**LM Studio に接続できません。** ターミナルで `lms server start` を実行し、チャットモデルと埋め込みモデルを読み込んでください。"
          }
        />
      </div>
    );
  const missing = [
    !status.chatAvailable && `チャット: ${status.chatModel}`,
    !status.embedAvailable && `埋め込み: ${status.embedModel}`,
  ].filter(Boolean);
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-zinc-500">
      <span className="flex items-center gap-1.5">
        <span className={`size-2 rounded-full ${missing.length ? "bg-amber-500" : "bg-emerald-500"}`} />
        LM Studio 接続中
      </span>
      <span className="font-mono">chat: {status.chatModel.split("/").pop()}</span>
      <span className="font-mono">embed: {status.embedModel}</span>
      {missing.length > 0 && (
        <span className="text-amber-700">未読み込みのモデル（初回呼び出し時に自動ロードされる場合があります）: {missing.join(" / ")}</span>
      )}
    </div>
  );
}

function ModelSelect(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  models: EmbedModel[];
  allowNone?: boolean;
}) {
  return (
    <label className="flex items-center gap-2">
      {props.label}
      <select
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        className="max-w-56 rounded-md border border-zinc-300 px-2 py-1"
      >
        {props.allowNone && <option value="">なし</option>}
        {props.models.map((m) => (
          <option key={m.id} value={m.id}>
            {shortModel(m.id)}
          </option>
        ))}
      </select>
    </label>
  );
}

export function shortModel(id: string) {
  return id.split("/").pop()!.replace(/^text-embedding-/, "").replace(/\.gguf$/, "");
}
