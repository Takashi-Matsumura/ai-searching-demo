import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCsv, parseLine } from "../src/csv.ts";

test("カンマで区切る", () => {
  assert.deepEqual(parseLine("a,b,c"), ["a", "b", "c"]);
});

test("空の値も残す", () => {
  assert.deepEqual(parseLine("a,,c,"), ["a", "", "c", ""]);
});

test("ダブルクォートで囲まれた値の中のカンマは区切りではない", () => {
  assert.deepEqual(parseLine('1,"東京都,千代田区",x'), ["1", "東京都,千代田区", "x"]);
});

test('値の中の "" は " 1文字を表す', () => {
  assert.deepEqual(parseLine('"彼は""こんにちは""と言った",2'), ['彼は"こんにちは"と言った', "2"]);
});

test("囲まれた空文字", () => {
  assert.deepEqual(parseLine('"",a'), ["", "a"]);
});

test("見出し付きで読む", () => {
  assert.deepEqual(parseCsv("id,name\n1,りんご\n2,みかん\n"), [
    { id: "1", name: "りんご" },
    { id: "2", name: "みかん" },
  ]);
});

test("改行が CRLF でも値に \\r が混ざらない", () => {
  assert.deepEqual(parseCsv('id,name\r\n1,"A,B"\r\n'), [{ id: "1", name: "A,B" }]);
});
