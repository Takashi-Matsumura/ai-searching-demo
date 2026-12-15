// ミルキーウェイ 共通設定
// 外部API呼び出しのリトライやタイムアウトはここで一元管理する。

/** 外部API呼び出しの最大リトライ回数 */
export const MAX_RETRY_COUNT = 5;

/** リトライ間隔の初期値（ミリ秒）。指数バックオフで倍々に伸びる */
export const RETRY_BASE_DELAY_MS = 500;

/** リトライ間隔の上限（ミリ秒） */
export const MAX_RETRY_DELAY_MS = 8_000;

/** ラベル生成サービスのタイムアウト（ミリ秒）。v3.8.0 で 5000 → 8000 に変更 */
export const LABEL_SERVICE_TIMEOUT_MS = 8_000;

/** 決済ゲートウェイのタイムアウト（ミリ秒） */
export const PAYMENT_GATEWAY_TIMEOUT_MS = 10_000;

/** 夜間同期ジョブの開始時刻（時） */
export const NIGHTLY_SYNC_HOUR = 2;
