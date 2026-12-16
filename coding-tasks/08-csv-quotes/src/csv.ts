/** CSV の1行を値の配列にする */
export function parseLine(line: string): string[] {
  return line.split(",");
}

/** 1行目を見出しとして、各行をオブジェクトにする。空行は無視する */
export function parseCsv(text: string): Record<string, string>[] {
  const rows = text.split("\n").filter((l) => l !== "");
  const [header, ...body] = rows.map(parseLine);
  return body.map((cols) => Object.fromEntries(header.map((h, i) => [h, cols[i] ?? ""])));
}
