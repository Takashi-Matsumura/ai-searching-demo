/** ミルキーウェイ共通のアプリケーションエラー。code は engineering/error-codes.md を参照 */
export class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(`[${code}] ${message}`);
  }
}
