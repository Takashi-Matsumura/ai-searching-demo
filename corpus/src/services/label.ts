import { LABEL_SERVICE_TIMEOUT_MS, MAX_RETRY_COUNT } from "../config";
import { withRetry } from "../retry";
import { AppError } from "../errors";

/** 配送ラベル（送り状）を生成する */
export async function generateLabel(shipmentId: string): Promise<Buffer> {
  try {
    // ベンダーAPIは不安定なため、共通のリトライ回数まで再試行する
    return await withRetry(() => callVendor(shipmentId), MAX_RETRY_COUNT);
  } catch {
    // リトライを使い切ったらタイムアウトとして扱う
    throw new AppError("E-4031", `label generation timed out: ${shipmentId}`);
  }
}

async function callVendor(shipmentId: string): Promise<Buffer> {
  const res = await fetch(`https://label-vendor.example/api/labels/${shipmentId}`, {
    signal: AbortSignal.timeout(LABEL_SERVICE_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`vendor error ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}
