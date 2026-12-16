import { earnedPoints } from "./points.ts";
import { withTax } from "./tax.ts";

/** 会計の結果（支払額と付与ポイント） */
export function checkout(price: number, rank: "normal" | "gold" = "normal") {
  return { pay: withTax(price), points: earnedPoints(price, rank) };
}
