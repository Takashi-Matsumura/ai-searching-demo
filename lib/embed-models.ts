import { EMBED_MODEL, listEmbeddingModels } from "./llm";

/**
 * ブラウザから指定された埋め込みモデル名を、LM Studio が実際に持っている埋め込みモデルに限定する。
 * 任意の文字列をそのまま LM Studio に渡さない（チャットモデルの誤用や存在しないモデルの自動ロードを防ぐ）。
 */
export async function resolveEmbedModel(requested: string | undefined): Promise<string> {
  if (!requested) return EMBED_MODEL;
  const models = await listEmbeddingModels();
  if (!models.some((m) => m.id === requested)) throw new Error(`埋め込みモデルが見つかりません: ${requested}`);
  return requested;
}
