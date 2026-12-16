/**
 * 注文の合計金額を計算する。
 * 仕様: 小計に割引率を適用してから、消費税（10%）をかける。1円未満は切り捨て。
 */
export function calcTotal(subtotal: number, discountRate: number): number {
  const TAX_RATE = 0.1;
  const taxed = subtotal * (1 + TAX_RATE);
  return Math.round(taxed - subtotal * discountRate);
}
