import { connection } from "next/server";
import { CHAT_MODEL, EMBED_MODEL, LLM_BASE_URL, listModels } from "@/lib/llm";

/** LM Studio に繋がるか、どのモデルが使えるかを返す */
export async function GET() {
  await connection();
  try {
    const models = await listModels();
    const embedModels = models.filter((m) => m.type === "embeddings");
    return Response.json({
      ok: true,
      chatModel: CHAT_MODEL,
      embedModel: EMBED_MODEL,
      chatAvailable: models.some((m) => m.id === CHAT_MODEL),
      embedAvailable: embedModels.some((m) => m.id === EMBED_MODEL),
      embedModels,
    });
  } catch {
    return Response.json({ ok: false, chatModel: CHAT_MODEL, embedModel: EMBED_MODEL, baseUrl: LLM_BASE_URL, embedModels: [] });
  }
}
