import { test } from "node:test";
import assert from "node:assert/strict";
import { calcTotal } from "../src/price.ts";

test("割引なし", () => assert.equal(calcTotal(1000, 0), 1100));
test("20%割引", () => assert.equal(calcTotal(1000, 0.2), 880));
test("1円未満は切り捨て", () => assert.equal(calcTotal(999, 0.15), 934));
