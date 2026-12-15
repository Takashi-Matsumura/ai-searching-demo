import { readdir, readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";

/** 検索対象のフォルダ。環境変数で自分のフォルダに差し替えられる */
export const CORPUS_DIR = path.resolve(process.env.CORPUS_DIR ?? path.join(process.cwd(), "corpus"));

/**
 * AI（またはブラウザ）から渡された相対パスを CORPUS_DIR 内の絶対パスに解決する。
 * `../` などでフォルダの外に出ようとした場合は例外にする。
 */
export function resolveInCorpus(rel: string | undefined): string {
  const cleaned = (rel ?? ".").replace(/^\/+/, "") || ".";
  const abs = path.resolve(CORPUS_DIR, cleaned);
  if (abs !== CORPUS_DIR && !abs.startsWith(CORPUS_DIR + path.sep)) {
    throw new Error(`検索対象フォルダの外は参照できません: ${rel}`);
  }
  return abs;
}

/**
 * resolveInCorpus に加え、シンボリックリンクを解決した実体パスでもフォルダ内かを確認する。
 * また `.git` や `.env` のような隠しファイル・フォルダ（一覧にも出さないもの）は拒否する。
 */
export async function resolveInCorpusReal(rel: string | undefined): Promise<string> {
  const abs = resolveInCorpus(rel);
  if (toRel(abs).split("/").some((seg) => seg.startsWith(".") && seg !== ".")) {
    throw new Error(`隠しファイルは参照できません: ${rel}`);
  }
  const real = await realpath(abs).catch(() => {
    throw new Error(`見つかりません: ${toRel(abs)}`);
  });
  const corpusReal = await realpath(CORPUS_DIR);
  if (real !== corpusReal && !real.startsWith(corpusReal + path.sep)) {
    throw new Error("検索対象フォルダの外は参照できません");
  }
  return abs;
}

export function toRel(abs: string) {
  return path.relative(CORPUS_DIR, abs).split(path.sep).join("/") || ".";
}

/** フォルダ以下のファイルを再帰的に列挙（隠しファイルは除外） */
export async function listFiles(dirAbs = CORPUS_DIR): Promise<string[]> {
  const out: string[] = [];
  const entries = await readdir(dirAbs, { withFileTypes: true });
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.name.startsWith(".")) continue;
    const abs = path.join(dirAbs, e.name);
    if (e.isDirectory()) out.push(...(await listFiles(abs)));
    else if (e.isFile()) out.push(abs);
  }
  return out;
}

export async function readText(abs: string) {
  await resolveInCorpusReal(toRel(abs));
  const real = await realpath(abs);
  const s = await stat(real);
  if (!s.isFile()) throw new Error(`ファイルではありません: ${toRel(abs)}`);
  if (s.size > 1_000_000) throw new Error(`ファイルが大きすぎます: ${toRel(abs)}`);
  return readFile(real, "utf8");
}
