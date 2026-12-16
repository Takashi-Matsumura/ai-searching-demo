import { test } from "node:test";
import assert from "node:assert/strict";
import { slugify } from "../src/slug.ts";

test("小文字にして空白をハイフンに", () => assert.equal(slugify("Hello World"), "hello-world"));
test("前後の空白を除く", () => assert.equal(slugify("  Next.js Tips  "), "nextjs-tips"));
test("英数字とハイフン以外は除く", () => assert.equal(slugify("What's new in 2026?"), "whats-new-in-2026"));
test("連続するハイフンは1つに", () => assert.equal(slugify("a  -  b"), "a-b"));
test("先頭と末尾のハイフンは除く", () => assert.equal(slugify("-draft-"), "draft"));
