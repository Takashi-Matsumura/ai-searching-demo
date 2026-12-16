import Link from "next/link";
import { HowItWorks, UnderTheHood } from "./components/explainer";
import { SearchLab } from "./components/search-lab";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-7xl space-y-10 px-5 py-10 sm:px-8">
      <header className="max-w-3xl space-y-3">
        <p className="font-mono text-xs tracking-wider text-zinc-500">LOCAL AI SEARCH LAB</p>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">RAG と Agentic 検索を並べて見る</h1>
        <p className="text-[15px] leading-7 text-zinc-600">
          同じ質問を、<b className="text-amber-700">ベクトル検索で断片を集める RAG</b> と、
          <b className="text-violet-700">AI が grep などのコマンドを自分で使って調べる Agentic 検索</b>
          に投げ、途中経過を並べて比べます。AI はすべて手元の LM Studio で動いています。
          検索対象は架空の会社「ほしぞら物流」の社内資料とソースコード（<code className="font-mono text-sm">corpus/</code>）です。
        </p>
        <p className="text-sm">
          <Link href="/coding" className="text-sky-700 underline">
            → 同じ仕組みで「コードを直す」エージェントを見る
          </Link>
        </p>
      </header>

      <SearchLab />

      <div className="space-y-5">
        <h2 className="text-xl font-semibold tracking-tight">仕組み</h2>
        <HowItWorks />
        <UnderTheHood />
      </div>
    </main>
  );
}
