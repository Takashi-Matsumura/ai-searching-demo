import { formatDateJa } from "./format.ts";

/** 注文確認メールの本文を作る */
export function orderMail(name: string, orderedAt: Date): string {
  return `${name} 様\nご注文日: ${formatDateJa(orderedAt)}\nご注文ありがとうございました。`;
}
