import { connection } from "next/server";
import { listAllModels } from "@/lib/providers";

/** 設定されているプロバイダと、そこで使えるモデルの一覧を返す */
export async function GET() {
  await connection();
  const { providers, models } = await listAllModels();
  return Response.json({
    providers,
    models,
    defaultChat: process.env.DEFAULT_CHAT_MODEL ?? null,
    defaultEmbed: process.env.DEFAULT_EMBED_MODEL ?? null,
  });
}
