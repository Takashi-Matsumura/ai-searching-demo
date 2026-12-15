import { connection } from "next/server";
import { CHAT_MODEL, EMBED_MODEL, LLM_BASE_URL } from "@/lib/llm";

/** LM Studio に繋がるか、必要なモデルが読み込まれているかを返す */
export async function GET() {
  await connection();
  try {
    const res = await fetch(`${LLM_BASE_URL}/models`, { signal: AbortSignal.timeout(3000) });
    const json = (await res.json()) as { data: { id: string }[] };
    const ids = json.data.map((m) => m.id);
    return Response.json({
      ok: true,
      chatModel: CHAT_MODEL,
      embedModel: EMBED_MODEL,
      chatAvailable: ids.includes(CHAT_MODEL),
      embedAvailable: ids.includes(EMBED_MODEL),
    });
  } catch {
    return Response.json({ ok: false, chatModel: CHAT_MODEL, embedModel: EMBED_MODEL, baseUrl: LLM_BASE_URL });
  }
}
