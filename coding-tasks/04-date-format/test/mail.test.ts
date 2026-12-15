import { test } from "node:test";
import assert from "node:assert/strict";
import { orderMail } from "../src/mail.ts";

test("注文日が正しく表示される", () => {
  const body = orderMail("山田", new Date(2026, 11, 16)); // 2026年12月16日
  assert.match(body, /ご注文日: 2026年12月16日/);
});

test("1月も正しい", () => {
  const body = orderMail("佐藤", new Date(2027, 0, 5));
  assert.match(body, /ご注文日: 2027年01月05日/);
});
