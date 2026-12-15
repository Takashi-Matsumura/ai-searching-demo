"use client";

import { useState } from "react";
import { Linkify } from "./rich-text";

type GoldResult = { path: string; text: string; rank: number | null };
type PresetResult = {
  label: string;
  found: number;
  total: number;
  gold: GoldResult[];
  top: { path: string; startLine: number; endLine: number; score: number }[];
};
type ModelResult = { model: string; dims: number; chunks: number; indexMs: number; cached: boolean; presets: PresetResult[] };

const short = (id: string) => id.split("/").pop()!.replace(/^text-embedding-/, "").replace(/\.gguf$/, "");

/**
 * LLM を通さず「検索だけ」を埋め込みモデル間で比べる表。
 * 正解の根拠（各プリセットに定義）を含むチャンクが、類似度ランキングの何位に来たかを見る。
 */
export function RetrievalEval({ models, topK }: { models: string[]; topK: number }) {
  const [data, setData] = useState<{ topK: number; results: ModelResult[] } | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const run = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/retrieval-eval", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ models, topK }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setData(json);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const presetLabels = data?.results[0]?.presets.map((p) => p.label) ?? [];

  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h3 className="font-semibold">埋め込みモデルの検索精度を比べる（LLM なし）</h3>
          <p className="mt-1 text-sm leading-6 text-zinc-500">
            RAG の「検索」部分だけを取り出して比べます。各プリセット質問には正解の根拠となる箇所を決めてあり、
            それを含むチャンクが類似度ランキングの上位 k 件（今は k={topK}）に入ったかを数えます。
            LLM の回答は毎回ぶれますが、この順位は何度実行しても同じです。
          </p>
        </div>
        <button
          type="button"
          onClick={run}
          disabled={loading || models.length === 0}
          className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-40"
        >
          {loading ? "計算中…（初回はインデックス作成あり）" : `${models.length}モデルで比較する`}
        </button>
      </div>

      {error && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">エラー: {error}</p>}

      {data && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="text-left">
                <th className="border-b border-zinc-200 py-2 pr-3 font-medium text-zinc-500">質問の種類</th>
                {data.results.map((r) => (
                  <th key={r.model} className="border-b border-zinc-200 px-3 py-2 font-mono text-xs font-medium">
                    {short(r.model)}
                    <span className="block font-sans font-normal text-zinc-400">
                      {r.dims}次元・{r.chunks}チャンク
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {presetLabels.map((label, i) => (
                <tr key={label}>
                  <td className="border-b border-zinc-100 py-2 pr-3">{label}</td>
                  {data.results.map((r) => {
                    const p = r.presets[i];
                    const key = `${r.model}|${label}`;
                    const ratio = p.found / p.total;
                    const color =
                      ratio === 1 ? "bg-emerald-100 text-emerald-900" : ratio > 0 ? "bg-amber-100 text-amber-900" : "bg-red-100 text-red-900";
                    return (
                      <td key={r.model} className="border-b border-zinc-100 px-3 py-2 align-top">
                        <button
                          type="button"
                          onClick={() => setOpen(open === key ? null : key)}
                          className="text-left"
                          title="クリックで詳細"
                        >
                          <span className={`rounded px-1.5 py-0.5 font-mono text-xs font-semibold ${color}`}>
                            {p.found}/{p.total}
                          </span>
                          <span className="ml-2 text-xs text-zinc-500">
                            正解の順位: {p.gold.map((g) => (g.rank ? `${g.rank}位` : "圏外")).join("・")}
                          </span>
                        </button>
                        {open === key && <Detail p={p} />}
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr className="font-medium">
                <td className="py-2 pr-3">合計</td>
                {data.results.map((r) => {
                  const f = r.presets.reduce((a, p) => a + p.found, 0);
                  const t = r.presets.reduce((a, p) => a + p.total, 0);
                  return (
                    <td key={r.model} className="px-3 py-2 font-mono">
                      {f}/{t}（{Math.round((f / t) * 100)}%）
                    </td>
                  );
                })}
              </tr>
            </tbody>
          </table>
          <p className="mt-2 text-xs text-zinc-400">
            セルをクリックすると、正解の箇所と実際に取れた上位 k 件を確認できます。
          </p>
        </div>
      )}
    </div>
  );
}

function Detail({ p }: { p: PresetResult }) {
  return (
    <div className="mt-2 space-y-2 rounded-md bg-zinc-50 p-2 text-xs">
      <div>
        <p className="font-medium text-zinc-600">正解の箇所</p>
        {p.gold.map((g, i) => (
          <p key={i} className="font-mono">
            {g.rank ? `${g.rank}位` : "圏外"} — <Linkify text={g.path} /> 「{g.text}」
          </p>
        ))}
      </div>
      <div>
        <p className="font-medium text-zinc-600">実際に取れた上位 {p.top.length} 件</p>
        {p.top.map((t, i) => (
          <p key={i} className="font-mono">
            {i + 1}. <Linkify text={`${t.path}:${t.startLine}-${t.endLine}`} /> ({t.score.toFixed(3)})
          </p>
        ))}
      </div>
    </div>
  );
}
