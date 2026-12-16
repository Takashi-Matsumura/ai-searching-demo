import { runCodingAgent } from "@/lib/coding/agent";
import { parseVariant } from "@/lib/coding/tools";
import { badRequest, ndjsonResponse } from "@/lib/ndjson";
import { resolveModel } from "@/lib/providers";

/** コーディングエージェントを実行し、途中経過を NDJSON で返す */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { taskId?: unknown; chatModel?: unknown; variant?: unknown };
  const taskId = typeof body.taskId === "string" && /^[\w-]+$/.test(body.taskId) ? body.taskId : "";
  if (!taskId) return Response.json({ error: "taskId が不正です" }, { status: 400 });
  try {
    const model = await resolveModel(typeof body.chatModel === "string" ? body.chatModel : undefined, "chat");
    return ndjsonResponse((signal) => runCodingAgent(taskId, model, signal, parseVariant(body.variant)), request);
  } catch (e) {
    return badRequest(e);
  }
}
