import { test } from "node:test";
import assert from "node:assert/strict";
import { receipt } from "../src/receipt.ts";

const items = [
  { name: "パン", price: 200, qty: 2, taxClass: "reduced" as const },
  { name: "皿", price: 1000, qty: 1 },
];

test("軽減税率の商品には名前の後に ※ が付く", () => {
  const r = receipt(items);
  assert.match(r, /^パン※ x2 ¥400$/m);
  assert.match(r, /^皿 x1 ¥1,000$/m);
});

test("税率ごとの対象額と税額が表示される", () => {
  const r = receipt(items);
  assert.match(r, /^10%対象 ¥1,000 消費税 ¥100$/m);
  assert.match(r, /^8%対象 ¥400 消費税 ¥32$/m);
});

test("合計は税率ごとの税額を足したもの", () => {
  const r = receipt(items);
  assert.match(r, /^小計 ¥1,400$/m);
  assert.match(r, /^合計 ¥1,532$/m);
  assert.match(r, /^※は軽減税率\(8%\)対象$/m);
});

test("軽減税率の商品がなければ 8% の行と注記は出さない", () => {
  const r = receipt([{ name: "皿", price: 1000, qty: 1 }]);
  assert.doesNotMatch(r, /8%/);
  assert.match(r, /^10%対象 ¥1,000 消費税 ¥100$/m);
  assert.match(r, /^合計 ¥1,100$/m);
});
