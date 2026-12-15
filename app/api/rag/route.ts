import { resolveEmbedModel } from "@/lib/embed-models";
import { ndjsonResponse, readQuestion } from "@/lib/ndjson";
import { runRag } from "@/lib/rag";

export async function POST(request: Request) {
  const { question, topK, embedModel } = await readQuestion(request);
  if (!question) return Response.json({ error: "question は必須です" }, { status: 400 });
  let model: string;
  try {
    model = await resolveEmbedModel(embedModel);
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
  return ndjsonResponse((signal) => runRag(question, model, topK, signal), request);
}
