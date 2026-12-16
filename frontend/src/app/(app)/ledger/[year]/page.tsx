import { staticLedgerYearParams } from "@/lib/ledger-static-params";
import { LedgerYearClient } from "./client";

export const dynamicParams = false;

export function generateStaticParams() {
  return staticLedgerYearParams();
}

export default function LedgerYearPage() {
  return <LedgerYearClient />;
}
