import type { Item } from "./types.ts";

export const TAX_RATE = 0.1;

/** 税抜の小計 */
export function subtotalOf(items: Item[]): number {
  return items.reduce((sum, it) => sum + it.price * it.qty, 0);
}

/** 消費税（1円未満切り捨て） */
export function taxOf(items: Item[]): number {
  return Math.floor(subtotalOf(items) * TAX_RATE);
}
