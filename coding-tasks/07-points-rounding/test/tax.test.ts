import { test } from "node:test";
import assert from "node:assert/strict";
import { withTax } from "../src/tax.ts";

test("税込価格は四捨五入", () => {
  assert.equal(withTax(1000), 1100);
  assert.equal(withTax(105), 116); // 115.5 → 116
  assert.equal(withTax(104), 114); // 114.4 → 114
});
