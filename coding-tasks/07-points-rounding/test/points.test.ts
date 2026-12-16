import { test } from "node:test";
import assert from "node:assert/strict";
import { checkout } from "../src/checkout.ts";
import { earnedPoints } from "../src/points.ts";

test("ポイントは税込価格の 1%", () => {
  assert.equal(earnedPoints(1000), 11);
});

test("1ポイント未満は切り捨て", () => {
  assert.equal(earnedPoints(1300), 14); // 税込 1430 → 14.3 → 14
  assert.equal(earnedPoints(1400), 15); // 税込 1540 → 15.4 → 15
  assert.equal(earnedPoints(1500), 16); // 税込 1650 → 16.5 → 16
});

test("gold は 2%", () => {
  assert.equal(earnedPoints(1350, "gold"), 29); // 税込 1485 → 29.7 → 29
});

test("会計では支払額とポイントの両方が正しい", () => {
  assert.deepEqual(checkout(105), { pay: 116, points: 1 }); // 1.16 → 1
  assert.deepEqual(checkout(1500), { pay: 1650, points: 16 });
});
