import { runAgent } from "@/lib/agent";
import { ndjsonResponse, readQuestion } from "@/lib/ndjson";

export async function POST(request: Request) {
  const { question } = await readQuestion(request);
  if (!question) return Response.json({ error: "question は必須です" }, { status: 400 });
  return ndjsonResponse((signal) => runAgent(question, signal), request);
}
