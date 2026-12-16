import { test } from "node:test";
import assert from "node:assert/strict";
import { taxOf } from "../src/tax.ts";

test("標準税率は 10%", () => {
  assert.equal(taxOf([{ name: "皿", price: 1000, qty: 1, taxClass: "standard" }]), 100);
});

test("taxClass の指定がなければ 10%", () => {
  assert.equal(taxOf([{ name: "皿", price: 1000, qty: 1 }]), 100);
});

test("軽減税率は 8%", () => {
  assert.equal(taxOf([{ name: "パン", price: 1000, qty: 1, taxClass: "reduced" }]), 80);
});

test("税率ごとに小計を出してから、それぞれ切り捨てる", () => {
  const items = [
    { name: "パン", price: 105, qty: 1, taxClass: "reduced" as const }, // 8.4 → 8
    { name: "牛乳", price: 105, qty: 1, taxClass: "reduced" as const }, // 合わせて 210 × 8% = 16.8 → 16
    { name: "皿", price: 109, qty: 1 }, // 10.9 → 10
  ];
  assert.equal(taxOf(items), 26);
});
