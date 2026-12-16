import { test } from "node:test";
import assert from "node:assert/strict";
import { allocate } from "../src/allocate.ts";

const warehouses = () => [
  { name: "東京", stock: { A: 3, B: 5 } },
  { name: "大阪", stock: { A: 4 } },
];

test("1つの倉庫で足りる注文", () => {
  const r = allocate([{ id: "o1", lines: [{ sku: "B", qty: 2 }] }], warehouses());
  assert.deepEqual(r.allocations, [{ orderId: "o1", sku: "B", warehouse: "東京", qty: 2 }]);
  assert.deepEqual(r.shortages, []);
});

test("足りない分を次の倉庫から引き当てる", () => {
  const r = allocate([{ id: "o1", lines: [{ sku: "A", qty: 5 }] }], warehouses());
  assert.deepEqual(r.allocations, [
    { orderId: "o1", sku: "A", warehouse: "東京", qty: 3 },
    { orderId: "o1", sku: "A", warehouse: "大阪", qty: 2 },
  ]);
  assert.deepEqual(r.shortages, []);
});

test("分割で引き当てた後の在庫が正しく、後の注文が残りを使える", () => {
  const r = allocate(
    [
      { id: "o1", lines: [{ sku: "A", qty: 5 }] },
      { id: "o2", lines: [{ sku: "A", qty: 2 }] },
    ],
    warehouses(),
  );
  assert.equal(r.stock.find((w) => w.name === "大阪")?.stock.A, 0);
  assert.deepEqual(r.allocations.filter((a) => a.orderId === "o2"), [{ orderId: "o2", sku: "A", warehouse: "大阪", qty: 2 }]);
  assert.deepEqual(r.shortages, []);
});

test("全倉庫で足りない分は shortages に入る", () => {
  const r = allocate([{ id: "o1", lines: [{ sku: "A", qty: 9 }] }], warehouses());
  assert.deepEqual(r.shortages, [{ orderId: "o1", sku: "A", qty: 2 }]);
  assert.equal(r.stock.find((w) => w.name === "東京")?.stock.A, 0);
});

test("引数の倉庫データは変更しない", () => {
  const ws = warehouses();
  allocate([{ id: "o1", lines: [{ sku: "A", qty: 5 }] }], ws);
  assert.deepEqual(ws, warehouses());
});
