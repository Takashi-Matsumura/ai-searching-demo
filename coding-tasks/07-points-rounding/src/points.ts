import { roundYen } from "./money.ts";
import { withTax } from "./tax.ts";

/**
 * 購入で付与するポイントを求める。
 * 仕様: 税込価格の 1%。1ポイント未満は切り捨て。会員ランクが gold なら 2%。
 */
export function earnedPoints(price: number, rank: "normal" | "gold" = "normal"): number {
  const rate = rank === "gold" ? 0.02 : 0.01;
  return roundYen(withTax(price) * rate);
}
