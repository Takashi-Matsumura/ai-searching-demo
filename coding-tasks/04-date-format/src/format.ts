const pad = (n: number) => String(n).padStart(2, "0");

/** Date を「YYYY年MM月DD日」形式にする */
export function formatDateJa(d: Date): string {
  return `${d.getFullYear()}年${pad(d.getMonth())}月${pad(d.getDate())}日`;
}
