import { NextResponse, type NextRequest } from "next/server";

// このデモの API はローカルのファイルを読み、ローカル LLM を動かす。
// 他の端末からのアクセスは「サーバを 127.0.0.1 にだけバインドする」ことで防いでいる
// （package.json の dev / start スクリプト）。Host ヘッダは送信側が自由に書けるので、
// ここでの検査はネットワークのアクセス制御ではなく、ブラウザ経由の攻撃への対策:
//  - Host が localhost 系でない → DNS リバインディング（evil.example を 127.0.0.1 に向ける攻撃）として拒否
//  - Origin が付いていて自分自身でない → 他サイトからのクロスオリジン呼び出し（CSRF）として拒否
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function hostname(hostHeader: string | null) {
  if (!hostHeader) return "";
  return hostHeader.startsWith("[") ? hostHeader.slice(0, hostHeader.indexOf("]") + 1) : hostHeader.split(":")[0];
}

export function proxy(request: NextRequest) {
  const host = request.headers.get("host");
  if (!LOCAL_HOSTS.has(hostname(host).toLowerCase())) {
    return NextResponse.json({ error: "このデモは localhost からのみ利用できます" }, { status: 403 });
  }
  const origin = request.headers.get("origin");
  if (origin) {
    let ok = false;
    try {
      ok = new URL(origin).host === host;
    } catch {}
    if (!ok) return NextResponse.json({ error: "クロスオリジンのリクエストは拒否します" }, { status: 403 });
  }
  return NextResponse.next();
}

export const config = { matcher: "/api/:path*" };
