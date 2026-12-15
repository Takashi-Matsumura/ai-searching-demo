"use client";

import { useEffect, useRef } from "react";

export type ViewerState = { path: string; text?: string; error?: string; start?: number; end?: number } | null;

/** 検索対象のファイルを行番号付きで表示し、参照された行をハイライトするドロワー */
export function FileViewer({ state, onClose }: { state: ViewerState; onClose: () => void }) {
  const target = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  // 参照された行がドロワーの中央に来るようにスクロール（背後のページは動かさない）
  useEffect(() => {
    const box = scroller.current;
    const row = target.current;
    if (box && row) box.scrollTop = row.offsetTop - box.clientHeight / 2;
  }, [state?.text, state?.start]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!state) return null;
  const lines = state.text?.split("\n") ?? [];

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-zinc-950/30" onClick={onClose}>
      <aside
        className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        aria-label={`ファイル ${state.path}`}
      >
        <header className="flex items-center justify-between border-b border-zinc-200 px-5 py-3">
          <div className="min-w-0">
            <p className="text-xs text-zinc-500">corpus/</p>
            <p className="truncate font-mono text-sm font-medium">{state.path}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-3 py-1.5 text-sm text-zinc-600 hover:bg-zinc-100"
          >
            閉じる（Esc）
          </button>
        </header>
        <div ref={scroller} className="relative flex-1 overflow-auto py-3 font-mono text-[13px] leading-6">
          {state.error && <p className="px-5 text-red-600">{state.error}</p>}
          {!state.text && !state.error && <p className="px-5 text-zinc-500">読み込み中…</p>}
          {lines.map((l, i) => {
            const n = i + 1;
            const hit = state.start !== undefined && n >= state.start && n <= (state.end ?? state.start);
            return (
              <div
                key={i}
                ref={n === state.start ? target : undefined}
                className={`flex ${hit ? "bg-amber-100" : ""}`}
              >
                <span className="w-12 shrink-0 select-none pr-3 text-right text-zinc-400">{n}</span>
                <span className="whitespace-pre-wrap break-all pr-5">{l || " "}</span>
              </div>
            );
          })}
        </div>
      </aside>
    </div>
  );
}
