import { subtotalOf, taxOf } from "./tax.ts";
import type { Item } from "./types.ts";

const yen = (n: number) => `¥${n.toLocaleString("ja-JP")}`;

/** レシートの本文を作る */
export function receipt(items: Item[]): string {
  const lines = items.map((it) => `${it.name} x${it.qty} ${yen(it.price * it.qty)}`);
  const subtotal = subtotalOf(items);
  const tax = taxOf(items);
  lines.push(`小計 ${yen(subtotal)}`);
  lines.push(`消費税 ${yen(tax)}`);
  lines.push(`合計 ${yen(subtotal + tax)}`);
  return lines.join("\n");
}
