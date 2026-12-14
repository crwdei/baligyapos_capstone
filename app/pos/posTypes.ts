export type CartLine = {
  productId: number;
  name: string;
  unit: string;
  pricingMode: "FIXED" | "WEIGHED";
  unitPriceCents: number;
  qty: number;
  standardPriceCents: number;
  wholesalePriceCents: number | null;
  wholesaleMinQty: number | null;
  salePriceCents: number | null;
  isOnSale: boolean;
};

export type CustomerStub = { id: number; name: string; balance_cents: number };
