// OpenAI 互換 API への最小限のクライアント（LM Studio / llama.cpp どちらでも動く）。
// 仕組みを見せるのが目的なので SDK は使わず、生の HTTP リクエストで書いている。
import type { ModelRef } from "./providers";

export type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export type ToolDefinition = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export type Usage = { prompt_tokens: number; completion_tokens: number };

export type ChatResult = {
  content: string;
  reasoning: string;
  toolCalls: ToolCall[];
  usage: Usage;
  /** "length" なら max_tokens で打ち切られた（生成の暴走など） */
  finishReason: string;
};

export async function chat(
  ref: ModelRef,
  messages: ChatMessage[],
  opts: { tools?: ToolDefinition[]; signal?: AbortSignal; maxTokens?: number } = {},
): Promise<ChatResult> {
  const res = await fetch(`${ref.provider.baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: ref.model,
      messages,
      tools: opts.tools,
      temperature: 0.2,
      ...(opts.maxTokens ? { max_tokens: opts.maxTokens } : {}),
    }),
    signal: opts.signal,
  });
  if (!res.ok) throw new Error(`LLM エラー（${ref.provider.label}）${res.status}: ${(await res.text()).slice(0, 300)}`);
  const json = await res.json();
  const choice = json.choices?.[0] ?? {};
  const msg = choice.message ?? {};
  // id が空のツール呼び出しを返すサーバもあるので補う（tool メッセージとの対応付けに必要）
  const toolCalls: ToolCall[] = (msg.tool_calls ?? []).map((c: ToolCall, i: number) => ({
    ...c,
    id: c.id || `call_${Date.now()}_${i}`,
  }));
  return {
    content: stripThink(msg.content ?? ""),
    reasoning: msg.reasoning_content ?? extractThink(msg.content ?? ""),
    toolCalls,
    finishReason: choice.finish_reason ?? "",
    usage: {
      prompt_tokens: json.usage?.prompt_tokens ?? 0,
      completion_tokens: json.usage?.completion_tokens ?? 0,
    },
  };
}

export async function embed(ref: ModelRef, texts: string[], signal?: AbortSignal): Promise<number[][]> {
  const res = await fetch(`${ref.provider.baseUrl}/embeddings`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: ref.model, input: texts }),
    signal,
  });
  if (!res.ok) throw new Error(`埋め込みエラー（${ref.provider.label}）${res.status}: ${(await res.text()).slice(0, 300)}`);
  const json = await res.json();
  return (json.data as { index: number; embedding: number[] }[])
    .sort((a, b) => a.index - b.index)
    .map((d) => d.embedding);
}

// 推論過程が <think> タグで本文に混ざるモデル向けの後始末
function stripThink(s: string) {
  return s.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}
function extractThink(s: string) {
  return [...s.matchAll(/<think>([\s\S]*?)<\/think>/g)].map((m) => m[1].trim()).join("\n");
}
