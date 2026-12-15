import { MAX_RETRY_COUNT, NIGHTLY_SYNC_HOUR } from "../config";
import { withRetry } from "../retry";

/**
 * 倉庫管理システム（WMS）と在庫を同期する夜間ジョブ。
 * 毎晩 NIGHTLY_SYNC_HOUR 時に起動する。v3.6.0 から差分同期。
 */
export async function runNightlySync(since: Date) {
  // WMS は夜間メンテナンスで一時的に落ちることがあるため、リトライ回数を倍にする
  const attempts = MAX_RETRY_COUNT * 2;
  const diff = await withRetry(() => fetchInventoryDiff(since), attempts);
  console.log(`[nightly-sync ${NIGHTLY_SYNC_HOUR}:00] ${diff.length} items synced`);
}

async function fetchInventoryDiff(since: Date): Promise<unknown[]> {
  const res = await fetch(`https://wms.example/api/inventory?since=${since.toISOString()}`);
  if (!res.ok) throw new Error(`wms error ${res.status}`);
  return res.json();
}
