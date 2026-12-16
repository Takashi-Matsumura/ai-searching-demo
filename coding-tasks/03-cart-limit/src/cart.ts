export type Item = { id: string; price: number };

export class Cart {
  private items: Item[] = [];

  add(item: Item) {
    if (this.items.length >= 5) {
      throw new Error("cart is full");
    }
    this.items.push(item);
  }

  get count() {
    return this.items.length;
  }
}
