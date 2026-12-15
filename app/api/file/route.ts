import { listFiles, readText, resolveInCorpus, toRel } from "@/lib/corpus";

/** 検索対象の資料をブラウザで閲覧するための API（?path= 指定でファイル本文、なしで一覧） */
export async function GET(request: Request) {
  const p = new URL(request.url).searchParams.get("path");
  try {
    if (!p) return Response.json({ files: (await listFiles()).map(toRel) });
    return Response.json({ path: p, text: await readText(resolveInCorpus(p)) });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
