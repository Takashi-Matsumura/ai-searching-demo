import { NextResponse, type NextRequest } from "next/server";

// このデモの API はローカルのファイルを読み、ローカル LLM を動かす。
// 同じ PC のブラウザからだけ使えるよう、Host と Origin を検査する。
//  - Host が localhost 系でない → LAN 内の他端末や DNS リバインディング経由のアクセスとみなして拒否
//  - Origin が付いていて自分自身でない → 他サイトからのクロスオリジン呼び出しとして拒否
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
