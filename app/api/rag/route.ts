import { badRequest, ndjsonResponse, readQuestion } from "@/lib/ndjson";
import { resolveModel } from "@/lib/providers";
import { runRag } from "@/lib/rag";

export async function POST(request: Request) {
  const { question, topK, chatModel, embedModel } = await readQuestion(request);
  if (!question) return Response.json({ error: "question は必須です" }, { status: 400 });
  try {
    const chat = await resolveModel(chatModel, "chat");
    const embed = await resolveModel(embedModel, "embedding");
    return ndjsonResponse((signal) => runRag(question, chat, embed, topK, signal), request);
  } catch (e) {
    return badRequest(e);
  }
}
