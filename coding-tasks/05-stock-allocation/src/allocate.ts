export type Line = { sku: string; qty: number };
export type Order = { id: string; lines: Line[] };
export type Warehouse = { name: string; stock: Record<string, number> };
export type Allocation = { orderId: string; sku: string; warehouse: string; qty: number };
export type Shortage = { orderId: string; sku: string; qty: number };

/**
 * 注文を倉庫の在庫に引き当てる。
 * 仕様:
 * - 注文は配列の順に処理する。倉庫は配列の順（優先度の高い順）に使う。
 * - 1つの倉庫で足りなければ、残りを次の倉庫から引き当てる（分割出荷してよい）。
 * - 引き当てた数だけ、その倉庫の在庫を減らす。後の注文は減った在庫から引き当てる。
 * - すべての倉庫を合わせても足りない行は、引き当てられた分だけを記録し、残りを shortages に入れる。
 * - 引数の warehouses は変更しない。
 */
export function allocate(orders: Order[], warehouses: Warehouse[]) {
  const stock = warehouses.map((w) => ({ name: w.name, stock: { ...w.stock } }));
  const allocations: Allocation[] = [];
  const shortages: Shortage[] = [];

  for (const order of orders) {
    for (const line of order.lines) {
      let remaining = line.qty;
      for (const w of stock) {
        const available = w.stock[line.sku] ?? 0;
        if (available > 0) {
          const take = Math.min(available, remaining);
          if (take > 0) {
            allocations.push({ orderId: order.id, sku: line.sku, warehouse: w.name, qty: take });
            w.stock[line.sku] = available - line.qty;
            remaining -= take;
          }
        }
        if (remaining === 0) break;
      }
      if (remaining > 0) {
        shortages.push({ orderId: order.id, sku: line.sku, qty: remaining });
      }
    }
  }

  return { allocations, shortages, stock };
}
