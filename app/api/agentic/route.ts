import { runAgent } from "@/lib/agent";
import { badRequest, ndjsonResponse, readQuestion } from "@/lib/ndjson";
import { resolveModel } from "@/lib/providers";

export async function POST(request: Request) {
  const { question, chatModel, embedModel, hybrid } = await readQuestion(request);
  if (!question) return Response.json({ error: "question は必須です" }, { status: 400 });
  try {
    const chat = await resolveModel(chatModel, "chat");
    // hybrid のときだけ埋め込みモデルを渡す（= semantic_search ツールが使えるようになる）
    const embed = hybrid ? await resolveModel(embedModel, "embedding") : undefined;
    return ndjsonResponse((signal) => runAgent(question, { chat, embed }, signal), request);
  } catch (e) {
    return badRequest(e);
  }
}
