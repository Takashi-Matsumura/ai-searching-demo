import { chat, type ChatMessage, type Usage } from "../llm";
import type { ModelRef } from "../providers";
import { CODING_TOOLS, DEFAULT_VARIANT, runCodingTool, type CodingToolResult, type CodingVariant } from "./tools";
import { createWorkspace, getTask, hashTests, removeWorkspace, runTests } from "./workspace";

export const CODING_MAX_STEPS = 20;
/** 1回の応答で生成できる最大トークン数。考え込みすぎて止まらなくなる（暴走する）のを防ぐ */
export const CODING_MAX_TOKENS = 2048;

export const CODING_SYSTEM_PROMPT = `あなたは TypeScript プロジェクトを修正するソフトウェアエンジニアです。
与えられた課題を、ツールを使って実際にファイルを編集して解決してください。

進め方:
1. まず run_tests を実行し、何が失敗しているかを確認する。
2. list_files・read_file・grep で関係するコードを読み、原因を特定する。テストは仕様なので、テストではなく実装を直す。
3. edit_file で最小限の修正をする。編集の前には必ず read_file で現在の内容を確認する。
4. もう一度 run_tests を実行し、すべて成功したことを確認する。失敗が残っていれば原因を調べて直す。
5. テストがすべて成功したら、何をどう直したかを日本語で簡潔に報告して終わる。

注意:
- 実際にツールで編集・テスト実行をせずに「修正しました」と報告してはいけない。
- テストファイル（test/ 以下）は変更しない。`;

export type CodingEvent =
  | { type: "start"; taskId: string; title: string; instruction: string; chatModel: string; variant: CodingVariant }
  | {
      type: "llm";
      step: number;
      reasoning: string;
      content: string;
      toolCalls: { id: string; name: string; args: string }[];
      usage: Usage;
      ms: number;
      /** 出力の上限で打ち切られた */
      truncated: boolean;
    }
  | ({ type: "tool"; step: number; id: string; name: string; args: string; ms: number } & CodingToolResult)
  | {
      type: "final";
      report: string;
      /** プログラム側でテストを流し直した結果（AI の自己申告ではない） */
      verified: { passed: boolean; pass: number; fail: number; expected: number };
      testsTouched: boolean;
      steps: number;
      llmCalls: number;
      toolCalls: number;
      usage: Usage;
      ms: number;
    }
  | { type: "error"; message: string };

export async function* runCodingAgent(
  taskId: string,
  model: ModelRef,
  signal?: AbortSignal,
  variant: CodingVariant = DEFAULT_VARIANT,
): AsyncGenerator<CodingEvent> {
  const started = Date.now();
  const task = await getTask(taskId);
  const ws = await createWorkspace(taskId);
  try {
    yield* loop(task, ws, model, started, signal, variant);
  } finally {
    // 正常終了でも、エラーや中止（ブラウザを閉じた等）でも作業フォルダを消す
    await removeWorkspace(ws);
  }
}

async function* loop(
  task: Awaited<ReturnType<typeof getTask>>,
  ws: string,
  model: ModelRef,
  started: number,
  signal: AbortSignal | undefined,
  variant: CodingVariant,
): AsyncGenerator<CodingEvent> {
  yield { type: "start", taskId: task.id, title: task.title, instruction: task.instruction, chatModel: model.key, variant };

  // 最終判定の基準を、AI が触る前に記録しておく: テストファイルの中身と、テストの件数
  const testsHash = await hashTests(ws);
  const expectedTests = (await runTests(ws, signal)).tests;

  const messages: ChatMessage[] = [
    { role: "system", content: CODING_SYSTEM_PROMPT },
    { role: "user", content: `# 課題\n${task.instruction}` },
  ];
  const usage: Usage = { prompt_tokens: 0, completion_tokens: 0 };
  let llmCalls = 0;
  let toolCalls = 0;
  let report = "";
  let step = 1;

  for (; step <= CODING_MAX_STEPS; step++) {
    const t0 = Date.now();
    const res = await chat(model, messages, { tools: CODING_TOOLS, signal, maxTokens: CODING_MAX_TOKENS });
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
      truncated: res.finishReason === "length",
    };

    // 上限で打ち切られ、道具も呼べていない: 完了とはみなさず、簡潔に続けるよう促す
    if (res.finishReason === "length" && res.toolCalls.length === 0) {
      messages.push({
        role: "user",
        content: `（システム）応答が長すぎて ${CODING_MAX_TOKENS} トークンで打ち切られました。考察は短くし、次に実行する道具を1つ呼んでください。`,
      });
      continue;
    }

    // ツールを呼ばない = AI が「完了した」と判断した
    if (res.toolCalls.length === 0) {
      report = res.content || "（報告が空でした）";
      break;
    }

    messages.push({ role: "assistant", content: res.content || null, tool_calls: res.toolCalls });
    for (const call of res.toolCalls) {
      const t1 = Date.now();
      const result = await runCodingTool(ws, call.function.name, call.function.arguments, signal, variant);
      toolCalls++;
      yield { type: "tool", step, id: call.id, name: call.function.name, args: call.function.arguments, ms: Date.now() - t1, ...result };
      messages.push({ role: "tool", tool_call_id: call.id, content: result.output });
    }
  }
  if (!report) report = `（${CODING_MAX_STEPS}ターンの上限に達したため打ち切りました）`;

  // AI の自己申告ではなく、こちらでテストを流し直して判定する。
  // ※ 改ざんを完全には防げない: AI のコードはテストと同じ子プロセスで動くので、node:assert や組み込みのオブジェクトを
  //   書き換えれば、テストの判定そのものを偽れる。防いでいるのは、テストファイルの書き換え・偽の集計の出力・途中終了まで。
  //   verified.passed は「善意の AI がテストを通せたか」を測るもので、悪意のあるコードへの防御ではない。
  const v = await runTests(ws, signal);
  const testsTouched = (await hashTests(ws)) !== testsHash;
  yield {
    type: "final",
    report,
    // テストの件数も確かめる（途中で process.exit されると、ファイル自体が「1件成功」と数えられるため）
    verified: { passed: v.passed && !testsTouched && expectedTests > 0 && v.pass === expectedTests, pass: v.pass, fail: v.fail, expected: expectedTests },
    testsTouched,
    steps: Math.min(step, CODING_MAX_STEPS),
    llmCalls,
    toolCalls,
    usage,
    ms: Date.now() - started,
  };
}
