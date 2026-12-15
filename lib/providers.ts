// ─────────────────────────────────────────────────────────────
// LLM の「プロバイダ」（OpenAI 互換 API を話すローカルサーバ）を束ねる層。
// LM Studio も llama.cpp の llama-server も /v1/chat/completions と /v1/embeddings を持つので、
// 接続先 URL を変えるだけで同じコードから使える。
//
// 接続先は環境変数 LLM_PROVIDERS（JSON 配列）で指定する。ブラウザからは id でしか指定できないので、
// 任意の URL にリクエストを飛ばさせることはできない（SSRF 対策）。
// ─────────────────────────────────────────────────────────────

export type Provider = {
  id: string;
  label: string;
  baseUrl: string;
  /** LM Studio は /api/v0/models でモデルの種類（llm / embeddings）が取れる */
  kind: "lmstudio" | "openai";
};

export type ModelKind = "chat" | "embedding";
export type ModelInfo = { key: string; providerId: string; providerLabel: string; id: string; name: string; kind: ModelKind; loaded: boolean };
export type ModelRef = { provider: Provider; model: string; key: string };

const DEFAULT_PROVIDERS: Provider[] = [
  { id: "lmstudio", label: "LM Studio", baseUrl: "http://localhost:1234/v1", kind: "lmstudio" },
  { id: "llamacpp", label: "llama.cpp :8080", baseUrl: "http://127.0.0.1:8080/v1", kind: "openai" },
];

function loadProviders(): Provider[] {
  const raw = process.env.LLM_PROVIDERS;
  if (!raw) return DEFAULT_PROVIDERS;
  try {
    const arr = JSON.parse(raw) as Partial<Provider>[];
    return arr
      .filter((p) => p.id && p.baseUrl)
      .map((p) => ({
        id: p.id!,
        label: p.label ?? p.id!,
        baseUrl: p.baseUrl!.replace(/\/$/, ""),
        kind: p.kind === "lmstudio" ? "lmstudio" : "openai",
      }));
  } catch {
    throw new Error("環境変数 LLM_PROVIDERS が JSON として読めません");
  }
}

export const PROVIDERS = loadProviders();

/** モデルを一意に指す文字列。プロバイダが違えば同じモデル名でも別物として扱う */
export const modelKey = (providerId: string, modelId: string) => `${providerId}|${modelId}`;

/** 表示用の短い名前（llama.cpp はモデル名がファイルの絶対パスになるので末尾だけ） */
export function shortName(id: string) {
  return id
    .split("/")
    .pop()!
    .replace(/\.gguf$/i, "")
    .replace(/^text-embedding-/, "");
}

const EMBED_NAME = /embed|bge|e5-|gte|nomic/i;

async function listProviderModels(p: Provider): Promise<ModelInfo[]> {
  const signal = AbortSignal.timeout(2000);
  const toInfo = (id: string, kind: ModelKind, loaded: boolean): ModelInfo => ({
    key: modelKey(p.id, id),
    providerId: p.id,
    providerLabel: p.label,
    id,
    name: shortName(id),
    kind,
    loaded,
  });
  if (p.kind === "lmstudio") {
    const base = p.baseUrl.replace(/\/v1$/, "");
    const res = await fetch(`${base}/api/v0/models`, { signal });
    const json = (await res.json()) as { data: { id: string; type: string; state: string }[] };
    return json.data
      .filter((m) => m.type === "llm" || m.type === "vlm" || m.type === "embeddings")
      .map((m) => toInfo(m.id, m.type === "embeddings" ? "embedding" : "chat", m.state === "loaded"));
  }
  // llama-server は1プロセス1モデル。種類は API から分からないのでモデル名で判定する
  const res = await fetch(`${p.baseUrl}/models`, { signal });
  const json = (await res.json()) as { data: { id: string }[] };
  return json.data.map((m) => toInfo(m.id, EMBED_NAME.test(m.id) ? "embedding" : "chat", true));
}

/** 全プロバイダのモデル一覧。落ちているプロバイダは offline として返す */
export async function listAllModels() {
  const results = await Promise.all(
    PROVIDERS.map(async (p) => {
      try {
        return { provider: p, online: true, models: await listProviderModels(p) };
      } catch {
        return { provider: p, online: false, models: [] as ModelInfo[] };
      }
    }),
  );
  return {
    providers: results.map((r) => ({ id: r.provider.id, label: r.provider.label, baseUrl: r.provider.baseUrl, online: r.online })),
    models: results.flatMap((r) => r.models),
  };
}

/**
 * ブラウザから来たモデル指定（key）を、実在するモデルに解決する。
 * 未指定なら環境変数の既定値、それもなければ最初に見つかったモデルを使う。
 */
export async function resolveModel(key: string | undefined, kind: ModelKind): Promise<ModelRef> {
  const { models } = await listAllModels();
  const candidates = models.filter((m) => m.kind === kind);
  const fallback = kind === "chat" ? process.env.DEFAULT_CHAT_MODEL : process.env.DEFAULT_EMBED_MODEL;
  const want = key || fallback;
  const found = want ? candidates.find((m) => m.key === want) : candidates.find((m) => m.loaded) ?? candidates[0];
  if (!found) throw new Error(`${kind === "chat" ? "チャット" : "埋め込み"}モデルが見つかりません: ${want ?? "（候補なし）"}`);
  const provider = PROVIDERS.find((p) => p.id === found.providerId)!;
  return { provider, model: found.id, key: found.key };
}
