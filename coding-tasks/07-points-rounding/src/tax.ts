import { roundYen } from "./money.ts";

/**
 * 税込価格を求める。
 * 仕様: 税抜価格 × 1.1 を、1円未満四捨五入。
 */
export function withTax(price: number): number {
  return roundYen(price * 1.1);
}
