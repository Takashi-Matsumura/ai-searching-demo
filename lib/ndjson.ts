/** AsyncGenerator のイベントを 1 行 1 JSON（NDJSON）でブラウザにストリーミングする */
export function ndjsonResponse<T>(gen: (signal: AbortSignal) => AsyncGenerator<T>, request: Request) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: unknown) => controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
      try {
        for await (const ev of gen(request.signal)) send(ev);
      } catch (e) {
        if (!request.signal.aborted) send({ type: "error", message: (e as Error).message });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" },
  });
}

export async function readQuestion(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  const question = typeof body.question === "string" ? body.question.trim().slice(0, 500) : "";
  const topK = Math.max(1, Math.min(10, Number(body.topK) || 4));
  return {
    question,
    topK,
    /** モデルは "プロバイダID|モデルID" の key で受け取り、サーバ側で実在するか検証する */
    chatModel: str(body.chatModel),
    embedModel: str(body.embedModel),
    hybrid: body.hybrid === true,
  };
}

/** エラーを 400 の JSON で返す小道具 */
export function badRequest(e: unknown) {
  return Response.json({ error: (e as Error).message }, { status: 400 });
}
