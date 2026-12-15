"use client";

import { createContext, useContext, type ReactNode } from "react";

export type OpenFile = (path: string, start?: number, end?: number) => void;
export const FileOpenerContext = createContext<OpenFile>(() => {});

// `hr/remote-work-policy.md:20` や `src/config.ts:5-8` のような「ファイル:行」表記
const CITATION = /([\w.-]+(?:\/[\w.-]+)*\.(?:md|ts|tsx|js|json|txt|ya?ml))(?::(\d+)(?:[-〜~](\d+))?)?/g;

/** ファイル参照をクリック可能にする（grep の出力やAIの回答の中で使う） */
export function Linkify({ text, dark = false }: { text: string; dark?: boolean }) {
  const open = useContext(FileOpenerContext);
  const parts: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(CITATION)) {
    const i = m.index ?? 0;
    if (i > last) parts.push(text.slice(last, i));
    const [whole, path, s, e] = m;
    parts.push(
      <button
        key={i}
        type="button"
        onClick={() => open(path, s ? Number(s) : undefined, e ? Number(e) : s ? Number(s) : undefined)}
        className={
          dark
            ? "rounded-sm text-sky-300 underline decoration-sky-700 underline-offset-2 hover:bg-white/10"
            : "rounded-sm text-sky-700 underline decoration-sky-300 underline-offset-2 hover:bg-sky-50 hover:decoration-sky-600"
        }
      >
        {whole}
      </button>,
    );
    last = i + whole.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

/** AI の回答用の、ごく簡単な Markdown 表示（太字・インラインコード・箇条書き・ファイル参照リンク） */
export function Answer({ text }: { text: string }) {
  // Markdown の表（| で始まる連続行）をひとまとまりにする
  const blocks: (string | string[][])[] = [];
  for (const line of text.split("\n")) {
    if (/^\s*\|.*\|\s*$/.test(line)) {
      if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) continue; // 区切り行 |---|---|
      const cells = line.trim().slice(1, -1).split("|").map((c) => c.trim());
      const prev = blocks.at(-1);
      if (Array.isArray(prev)) prev.push(cells);
      else blocks.push([cells]);
    } else blocks.push(line);
  }
  return (
    <div className="space-y-1.5 text-[15px] leading-7 text-zinc-800">
      {blocks.map((line, i) => {
        if (Array.isArray(line)) return <Table key={i} rows={line} />;
        if (!line.trim()) return <div key={i} className="h-1" />;
        const bullet = /^\s*(?:[-*・]|\d+\.)\s+/.exec(line);
        const body = bullet ? line.slice(bullet[0].length) : line;
        const heading = /^#{1,4}\s+/.exec(body);
        const content = <Inline text={heading ? body.slice(heading[0].length) : body} />;
        if (heading) return <p key={i} className="font-semibold">{content}</p>;
        if (bullet)
          return (
            <div key={i} className="flex gap-2 pl-1">
              <span className="select-none text-zinc-400">{/^\s*\d/.test(bullet[0]) ? bullet[0].trim() : "•"}</span>
              <span>{content}</span>
            </div>
          );
        return <p key={i}>{content}</p>;
      })}
    </div>
  );
}

function Table({ rows }: { rows: string[][] }) {
  const [head, ...body] = rows;
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr>
            {head.map((c, j) => (
              <th key={j} className="border-b border-zinc-300 px-2 py-1 text-left font-semibold">
                <Inline text={c} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((r, k) => (
            <tr key={k}>
              {r.map((c, j) => (
                <td key={j} className="border-b border-zinc-100 px-2 py-1 align-top">
                  <Inline text={c} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Inline({ text }: { text: string }) {
  // **太字** と `コード` を分解し、それぞれの中でファイル参照をリンク化
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return (
    <>
      {tokens.map((t, i) => {
        if (t.startsWith("**") && t.endsWith("**"))
          return (
            <strong key={i} className="font-semibold text-zinc-950">
              <Linkify text={t.slice(2, -2)} />
            </strong>
          );
        if (t.startsWith("`") && t.endsWith("`"))
          return (
            <code key={i} className="rounded bg-zinc-100 px-1 py-0.5 font-mono text-[0.85em]">
              <Linkify text={t.slice(1, -1)} />
            </code>
          );
        return <Linkify key={i} text={t} />;
      })}
    </>
  );
}
