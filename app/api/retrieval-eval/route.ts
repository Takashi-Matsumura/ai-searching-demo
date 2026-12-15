import { PRESETS } from "@/lib/presets";
import { resolveModel, shortName } from "@/lib/providers";
import { getIndex, retrieve } from "@/lib/rag";

/**
 * LLM を使わず「検索部分だけ」を評価する。
 * 各プリセット質問について、正解の根拠を含むチャンクが類似度ランキングの何位に来たかを返す。
 * LLM の回答は毎回ぶれるが、検索の順位は決定的なので埋め込みモデルの比較に向いている。
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { models?: unknown; topK?: unknown };
  const topK = Math.max(1, Math.min(10, Number(body.topK) || 4));
  const requested = Array.isArray(body.models) ? body.models.filter((m): m is string => typeof m === "string").slice(0, 8) : [];
  try {
    const models = await Promise.all(requested.map((m) => resolveModel(m, "embedding")));
    const results = [];
    for (const ref of models) {
      const t0 = Date.now();
      const { index, cached } = await getIndex(ref);
      const presets = [];
      for (const p of PRESETS) {
        const { hits } = await retrieve(index, ref, p.question, index.chunks.length, request.signal);
        const gold = p.gold.map((g) => {
          const rank = hits.findIndex((h) => h.path === g.path && h.text.includes(g.text)) + 1;
          return { ...g, rank: rank || null };
        });
        presets.push({
          label: p.label,
          found: gold.filter((g) => g.rank !== null && g.rank <= topK).length,
          total: gold.length,
          gold,
          top: hits.slice(0, topK).map((h) => ({ path: h.path, startLine: h.startLine, endLine: h.endLine, score: h.score })),
        });
      }
      results.push({ model: ref.key, label: `${shortName(ref.model)}（${ref.provider.label}）`, dims: index.dims, chunks: index.chunks.length, indexMs: index.builtMs, cached, ms: Date.now() - t0, presets });
    }
    return Response.json({ topK, results });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
