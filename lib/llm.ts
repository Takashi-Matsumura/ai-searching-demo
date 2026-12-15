// LM Studio（OpenAI 互換 API）への最小限のクライアント。
// 仕組みを見せるのが目的なので SDK は使わず、生の HTTP リクエストで書いている。

export const LLM_BASE_URL = process.env.LMSTUDIO_BASE_URL ?? "http://localhost:1234/v1";
export const CHAT_MODEL =
  process.env.CHAT_MODEL ?? "deepreinforce-ai/ornith-1.0-9b-gguf/ornith-1.0-9b-q4_k_m.gguf";
export const EMBED_MODEL = process.env.EMBED_MODEL ?? "text-embedding-nomic-embed-text-v1.5";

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
};

export async function chat(
  messages: ChatMessage[],
  opts: { tools?: ToolDefinition[]; signal?: AbortSignal } = {},
): Promise<ChatResult> {
  const res = await fetch(`${LLM_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: CHAT_MODEL,
      messages,
      tools: opts.tools,
      temperature: 0.2,
    }),
    signal: opts.signal,
  });
  if (!res.ok) throw new Error(`LLM エラー ${res.status}: ${await res.text()}`);
  const json = await res.json();
  const msg = json.choices?.[0]?.message ?? {};
  return {
    content: stripThink(msg.content ?? ""),
    reasoning: msg.reasoning_content ?? extractThink(msg.content ?? ""),
    toolCalls: msg.tool_calls ?? [],
    usage: {
      prompt_tokens: json.usage?.prompt_tokens ?? 0,
      completion_tokens: json.usage?.completion_tokens ?? 0,
    },
  };
}

export async function embed(texts: string[], signal?: AbortSignal): Promise<number[][]> {
  const res = await fetch(`${LLM_BASE_URL}/embeddings`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: EMBED_MODEL, input: texts }),
    signal,
  });
  if (!res.ok) throw new Error(`埋め込みエラー ${res.status}: ${await res.text()}`);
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
