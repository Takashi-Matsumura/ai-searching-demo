import { AGENT_MAX_STEPS, AGENT_SYSTEM_PROMPT, HYBRID_PROMPT_ADDITION } from "@/lib/agent";
import { RAG_SYSTEM_PROMPT } from "@/lib/rag";
import { SEMANTIC_SEARCH_TOOL, TOOL_DEFINITIONS } from "@/lib/tools";
import type { ReactNode } from "react";

function Box({ children, tone }: { children: ReactNode; tone: "amber" | "violet" | "zinc" }) {
  const cls = {
    amber: "border-amber-200 bg-amber-50 text-amber-950",
    violet: "border-violet-200 bg-violet-50 text-violet-950",
    zinc: "border-zinc-200 bg-white text-zinc-800",
  }[tone];
  return <div className={`rounded-md border px-3 py-2 text-center text-sm ${cls}`}>{children}</div>;
}

const Arrow = () => <div className="text-center text-zinc-300">↓</div>;

/** 2つの方式の流れを図で並べる */
export function HowItWorks() {
  return (
    <section className="grid gap-5 lg:grid-cols-2">
      <div className="rounded-xl border border-zinc-200 bg-white p-5">
        <h3 className="font-semibold">RAG：一本道のパイプライン</h3>
        <p className="mt-1 text-sm text-zinc-500">何を読むかを決めるのは AI ではなく「ベクトルの類似度計算」</p>
        <div className="mt-4 grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-zinc-500">事前準備（質問の前）</p>
            <Box tone="zinc">資料</Box>
            <Arrow />
            <Box tone="amber">チャンクに分割</Box>
            <Arrow />
            <Box tone="amber">埋め込みモデルでベクトル化</Box>
            <Arrow />
            <Box tone="amber">ベクトルDBに保存</Box>
          </div>
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-zinc-500">質問のたびに</p>
            <Box tone="zinc">質問</Box>
            <Arrow />
            <Box tone="amber">質問をベクトル化</Box>
            <Arrow />
            <Box tone="amber">似ているチャンク上位 k 件</Box>
            <Arrow />
            <Box tone="amber">LLM が1回だけ読んで回答</Box>
          </div>
        </div>
        <ul className="mt-4 space-y-1 text-sm leading-6 text-zinc-600">
          <li>＋ 速い・安い（LLM 呼び出しは1回）。言い換えや曖昧な質問に強い</li>
          <li>− 取れなかった断片は LLM から見えない。やり直しも、参照を辿ることもできない</li>
          <li>− 型番・コード・変数名などの完全一致や、「すべて挙げて」系が苦手</li>
        </ul>
      </div>

      <div className="rounded-xl border border-zinc-200 bg-white p-5">
        <h3 className="font-semibold">Agentic 検索：AI が回すループ</h3>
        <p className="mt-1 text-sm text-zinc-500">何をどう探すかを AI 自身が tool calling で決める</p>
        <div className="mt-4 space-y-1.5">
          <Box tone="zinc">質問 ＋ 使える道具の説明（grep / read_file / list_files）</Box>
          <Arrow />
          <div className="rounded-lg border-2 border-dashed border-violet-300 p-3">
            <p className="mb-2 text-center text-xs font-medium text-violet-700">
              ここを繰り返す（このデモでは最大{AGENT_MAX_STEPS}回）
            </p>
            <div className="grid grid-cols-3 items-center gap-2">
              <Box tone="violet">
                AI が次の一手を決める
                <span className="block text-xs text-violet-600">「E-4031 で grep しよう」</span>
              </Box>
              <Box tone="violet">
                プログラムがツールを実行
                <span className="block text-xs text-violet-600">rg -n E-4031</span>
              </Box>
              <Box tone="violet">
                結果を会話に追加して AI に返す
                <span className="block text-xs text-violet-600">「3件ヒット…」</span>
              </Box>
            </div>
          </div>
          <Arrow />
          <Box tone="zinc">AI がツールを呼ばずに文章を返したら、それが最終回答</Box>
        </div>
        <ul className="mt-4 space-y-1 text-sm leading-6 text-zinc-600">
          <li>＋ 事前準備（インデックス）不要。資料を更新してもすぐ反映</li>
          <li>＋ 0件なら言い換え、参照があれば辿る、と自分で軌道修正できる</li>
          <li>− LLM を何度も呼ぶので遅く、トークンも多い。検索の質は tool calling の賢さ次第</li>
          <li className="text-emerald-800">
            ◎ ハイブリッド型: RAG のベクトル検索も「道具の一つ」として渡し、grep と使い分けさせる
          </li>
        </ul>
      </div>
    </section>
  );
}

/** AI に実際に渡しているプロンプトとツール定義をそのまま見せる */
export function UnderTheHood() {
  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-5">
      <h3 className="font-semibold">舞台裏：AI に実際に渡しているもの</h3>
      <p className="mt-1 text-sm leading-6 text-zinc-500">
        Agentic 検索の「魔法」の正体はこれだけです。AI はツールの名前・説明文・引数の型を読み、
        <code className="mx-1 rounded bg-zinc-100 px-1 font-mono text-xs">{`{"name":"grep","arguments":{"pattern":"E-4031"}}`}</code>
        のような JSON を返します。それを実際に実行するのは、こちら側のプログラム（
        <code className="font-mono text-xs">lib/agent.ts</code> の while ループ）です。
      </p>
      <div className="mt-4 space-y-2">
        <Detail title="Agentic 検索のシステムプロンプト">{AGENT_SYSTEM_PROMPT}</Detail>
        <Detail title="ツール定義（OpenAI 互換の tools パラメータ）">{JSON.stringify(TOOL_DEFINITIONS, null, 2)}</Detail>
        <Detail title="ハイブリッド型で追加されるプロンプト">{HYBRID_PROMPT_ADDITION.trim()}</Detail>
        <Detail title="ハイブリッド型で追加されるツール（semantic_search）">
          {JSON.stringify(SEMANTIC_SEARCH_TOOL, null, 2)}
        </Detail>
        <Detail title="RAG のシステムプロンプト">{RAG_SYSTEM_PROMPT}</Detail>
      </div>
    </section>
  );
}

function Detail({ title, children }: { title: string; children: string }) {
  return (
    <details className="rounded-lg border border-zinc-200">
      <summary className="cursor-pointer px-4 py-2.5 text-sm font-medium">{title}</summary>
      <pre className="max-h-96 overflow-auto border-t border-zinc-100 bg-zinc-50 px-4 py-3 font-mono text-xs leading-5 whitespace-pre-wrap text-zinc-700">
        {children}
      </pre>
    </details>
  );
}
