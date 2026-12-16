import { test } from "node:test";
import assert from "node:assert/strict";
import { Cart } from "../src/cart.ts";
import { config } from "../src/config.ts";

test("設定値の上限まで入れられる", () => {
  const cart = new Cart();
  for (let i = 0; i < config.maxCartItems; i++) cart.add({ id: `p${i}`, price: 100 });
  assert.equal(cart.count, config.maxCartItems);
});

test("上限を超えるとエラー", () => {
  const cart = new Cart();
  for (let i = 0; i < config.maxCartItems; i++) cart.add({ id: `p${i}`, price: 100 });
  assert.throws(() => cart.add({ id: "over", price: 100 }), /cart is full/);
});
