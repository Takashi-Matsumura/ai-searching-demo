import { MAX_RETRY_COUNT, PAYMENT_GATEWAY_TIMEOUT_MS } from "../config";
import { withRetry } from "../retry";
import { AppError } from "../errors";

/** カード決済を実行する。接続失敗時はリトライし、それでも駄目なら E-2010 */
export async function charge(orderId: string, amount: number) {
  try {
    return await withRetry(() => callGateway(orderId, amount), MAX_RETRY_COUNT);
  } catch {
    throw new AppError("E-2010", `payment gateway unreachable: ${orderId}`);
  }
}

async function callGateway(orderId: string, amount: number) {
  const res = await fetch("https://pay-gateway.example/v1/charges", {
    method: "POST",
    body: JSON.stringify({ orderId, amount }),
    signal: AbortSignal.timeout(PAYMENT_GATEWAY_TIMEOUT_MS),
  });
  if (res.status === 402) throw new AppError("E-2003", "card declined");
  if (!res.ok) throw new Error(`gateway error ${res.status}`);
  return res.json();
}
