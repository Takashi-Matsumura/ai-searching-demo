import { CODING_MAX_STEPS, CODING_SYSTEM_PROMPT } from "@/lib/coding/agent";
import { CODING_TOOLS } from "@/lib/coding/tools";
import Link from "next/link";
import { CodingLab } from "../components/coding-lab";

export const metadata = { title: "ローカル AI コーディングエージェント" };

export default function CodingPage() {
  return (
    <main className="mx-auto w-full max-w-5xl space-y-10 px-5 py-10 sm:px-8">
      <header className="max-w-3xl space-y-3">
        <Link href="/" className="text-xs text-sky-700 underline">
          ← 検索の比較に戻る
        </Link>
        <p className="font-mono text-xs tracking-wider text-zinc-500">LOCAL AI CODING AGENT</p>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">最小のコーディングエージェント</h1>
        <p className="text-[15px] leading-7 text-zinc-600">
          失敗するテスト付きの小さな課題を、手元の LLM に
          <b className="text-sky-700">読む</b>・<b className="text-amber-700">書く</b>・<b className="text-violet-700">確かめる</b>
          の道具だけで直させます。Claude Code や Codex も、骨格はこの「LLM に聞く → 道具を実行 → 結果を返す」の繰り返しです。
          課題は実行のたびに一時フォルダへ複製するので、元のファイルは変わりません。
        </p>
      </header>

      <CodingLab />

      <div className="space-y-4">
        <h2 className="text-xl font-semibold tracking-tight">仕組み</h2>
        <ol className="list-decimal space-y-2 pl-5 text-sm leading-6 text-zinc-700">
          <li>課題の指示と、下のシステムプロンプト・道具の一覧を LLM に渡す。</li>
          <li>LLM が道具の呼び出しを返したら、プログラムが実行して結果を会話に追加し、もう一度 LLM に聞く。</li>
          <li>LLM が道具を呼ばずに文章だけを返したら「完了」とみなす（最大 {CODING_MAX_STEPS} ターン）。</li>
          <li>
            最後に<b>プログラム側でテストを流し直して</b>成否を判定する。AI の「直しました」という自己申告は信用しない。
          </li>
          <li>
            テストは macOS の sandbox-exec と Node の権限モデルで隔離して実行する（ネットワーク禁止、作業フォルダ以外の読み取り禁止、書き込み禁止、30秒で強制終了）。
          </li>
        </ol>
        <details className="rounded-lg border border-zinc-200 bg-white p-4">
          <summary className="cursor-pointer text-sm font-medium">システムプロンプト</summary>
          <pre className="mt-3 overflow-x-auto text-xs leading-5 whitespace-pre-wrap text-zinc-700">{CODING_SYSTEM_PROMPT}</pre>
        </details>
        <details className="rounded-lg border border-zinc-200 bg-white p-4">
          <summary className="cursor-pointer text-sm font-medium">道具の定義（LLM に渡す JSON）</summary>
          <pre className="mt-3 overflow-x-auto text-xs leading-5 text-zinc-700">{JSON.stringify(CODING_TOOLS, null, 2)}</pre>
        </details>
      </div>
    </main>
  );
}
