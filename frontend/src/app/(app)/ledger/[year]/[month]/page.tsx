import { staticLedgerMonthParams } from "@/lib/ledger-static-params";
import { LedgerMonthClient } from "./client";

export const dynamicParams = false;

export function generateStaticParams() {
  return staticLedgerMonthParams();
}

export default function LedgerMonthPage() {
  return <LedgerMonthClient />;
}
