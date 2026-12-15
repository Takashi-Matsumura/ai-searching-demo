import { chat, type ChatMessage, type Usage } from "./llm";
import { runTool, TOOL_DEFINITIONS } from "./tools";

export const AGENT_MAX_STEPS = 10;

export const AGENT_SYSTEM_PROMPT = `あなたは社内資料フォルダを調べて質問に答える調査アシスタントです。
あなたは資料の中身を最初は何も知りません。必ずツールを使って調べ、見つけた根拠だけに基づいて答えてください。

調べ方のコツ:
- まず質問からキーワード（固有名詞、コード、変数名、規程の用語）を抜き出して grep する。
- 0件なら、言い換え・類義語・表記ゆれ（例: テレワーク→在宅勤務、電話→内線）で検索し直す。
- 当たったファイルは read_file で前後を読み、内容を確認する。
- 資料の中に「〜を参照」とあれば、その参照先も調べる。
- 「すべて」「全部」と聞かれたら、取りこぼしがないよう網羅的に検索する。

回答のルール:
- 日本語で簡潔に答える。
- 根拠となった箇所を \`ファイルパス:行番号\` の形で必ず示す。
- 資料から分からないことは「資料からは分かりません」と答え、推測で補わない。`;

export type AgentEvent =
  | { type: "llm"; step: number; reasoning: string; content: string; toolCalls: { id: string; name: string; args: string }[]; usage: Usage; ms: number }
  | { type: "tool"; step: number; id: string; name: string; args: string; command: string; output: string; hits?: number; ms: number }
  | { type: "final"; answer: string; steps: number; llmCalls: number; toolCalls: number; usage: Usage; ms: number }
  | { type: "error"; message: string };

/**
 * Agentic 検索の本体。やっていることは驚くほど単純な while ループ:
 *   1. 会話履歴 + ツール定義を LLM に渡す
 *   2. LLM が「このツールをこの引数で呼んで」と返してきたら、それを実行して結果を履歴に追加
 *   3. LLM がツールを呼ばずに文章を返したら、それが最終回答
 */
export async function* runAgent(question: string, signal?: AbortSignal): AsyncGenerator<AgentEvent> {
  const started = Date.now();
  const messages: ChatMessage[] = [
    { role: "system", content: AGENT_SYSTEM_PROMPT },
    { role: "user", content: question },
  ];
  const usage: Usage = { prompt_tokens: 0, completion_tokens: 0 };
  let llmCalls = 0;
  let toolCallCount = 0;

  for (let step = 1; step <= AGENT_MAX_STEPS + 1; step++) {
    const isLast = step > AGENT_MAX_STEPS;
    if (isLast) {
      // 上限に達したら道具を取り上げ、ここまでの情報で答えさせる
      messages.push({
        role: "user",
        content: "調査の上限回数に達しました。ここまでに分かったことだけで回答してください。",
      });
    }

    const t0 = Date.now();
    const res = await chat(messages, { tools: isLast ? undefined : TOOL_DEFINITIONS, signal });
    llmCalls++;
    usage.prompt_tokens += res.usage.prompt_tokens;
    usage.completion_tokens += res.usage.completion_tokens;

    yield {
      type: "llm",
      step,
      reasoning: res.reasoning,
      content: res.content,
      toolCalls: res.toolCalls.map((c) => ({ id: c.id, name: c.function.name, args: c.function.arguments })),
      usage: res.usage,
      ms: Date.now() - t0,
    };

    // ツール呼び出しが無い = AI が「もう十分調べた」と判断した
    if (res.toolCalls.length === 0) {
      yield {
        type: "final",
        answer: res.content || "（回答が空でした）",
        steps: step,
        llmCalls,
        toolCalls: toolCallCount,
        usage,
        ms: Date.now() - started,
      };
      return;
    }

    messages.push({ role: "assistant", content: res.content || null, tool_calls: res.toolCalls });

    for (const call of res.toolCalls) {
      const t1 = Date.now();
      const result = await runTool(call.function.name, call.function.arguments);
      toolCallCount++;
      yield {
        type: "tool",
        step,
        id: call.id,
        name: call.function.name,
        args: call.function.arguments,
        command: result.command,
        output: result.output,
        hits: result.hits,
        ms: Date.now() - t1,
      };
      // 実行結果を「tool」ロールのメッセージとして履歴に積む。次のターンで AI がこれを読む
      messages.push({ role: "tool", tool_call_id: call.id, content: result.output });
    }
  }
}
