import { ndjsonResponse, readQuestion } from "@/lib/ndjson";
import { runRag } from "@/lib/rag";

export async function POST(request: Request) {
  const { question, topK } = await readQuestion(request);
  if (!question) return Response.json({ error: "question は必須です" }, { status: 400 });
  return ndjsonResponse((signal) => runRag(question, topK, signal), request);
}
