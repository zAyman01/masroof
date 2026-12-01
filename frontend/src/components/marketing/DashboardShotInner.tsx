"use client";

import { CategoryBarsChart } from "@/components/dashboard/CategoryBarsChart";
import { SpendVsIncomeChart } from "@/components/dashboard/SpendVsIncomeChart";
import type { CategoryTotal } from "@masroof/domain/aggregates";
import type { DailySeries } from "@masroof/domain/series";
import type { Dict, Lang } from "@/lib/i18n";

const INCOME = 1_000_000;
const DAILY: DailySeries = {
  lengthDays: 30,
  projectedRunOutDay: null,
  points: Array.from({ length: 18 }, (_, i) => ({
    date: `2026-01-${String(i + 1).padStart(2, "0")}`,
    day: i + 1,
    income: INCOME,
    spendTotal: 400_000 + (i + 1) * 21_000,
    spendVariable: (i + 1) * 21_000,
  })),
};
const cat = (key: string, nameAr: string, nameEn: string, total: number): CategoryTotal => ({ key, nameAr, nameEn, nature: "variable", total });
const CATEGORIES = [
  cat("groceries", "بقالة", "Groceries", 120_000),
  cat("transport", "مواصلات", "Transport", 90_000),
  cat("dining", "أكل برة", "Dining out", 60_000),
  cat("health", "صحة", "Health", 40_000),
];

export default function DashboardShotInner({ t, lang }: { t: Dict; lang: Lang }) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <SpendVsIncomeChart daily={DAILY} income={INCOME} t={t} lang={lang} />
      <CategoryBarsChart totals={CATEGORIES} t={t} lang={lang} />
    </div>
  );
}
