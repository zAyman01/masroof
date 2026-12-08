export type Piasters = number;
export type Nature = "fixed" | "variable";
export type Cycle = { start: string; end: string; lengthDays: number };
export type Category = {
  id: number;
  key: string;
  nameAr: string;
  nameEn: string;
  kind: "expense" | "income";
  nature: Nature;
  essential: boolean;
};
export type Txn = {
  id: number;
  date: string;
  amount: Piasters;
  type: "income" | "expense";
  categoryId: number;
  spendingChannelId?: number | null;
  merchantNorm: string;
  note: string;
  nature: Nature;
  essential: boolean;
  source: string;
};
