import { HomeIcon, LightbulbIcon, MessageCircleIcon, ReceiptTextIcon, SettingsIcon, TargetIcon, type LucideIcon } from "lucide-react";
import type { DictKey } from "./i18n";

export type NavItem = { href: string; labelKey: DictKey; icon: LucideIcon; primary?: true };

/** Bottom tab bar: top-level screens only, at most 5 (here 4). Ask is the raised centre action. */
export const TAB_ITEMS: NavItem[] = [
  { href: "/dashboard", labelKey: "navHome", icon: HomeIcon },
  { href: "/ask", labelKey: "navAsk", icon: MessageCircleIcon, primary: true },
  { href: "/insights", labelKey: "navInsights", icon: LightbulbIcon },
  { href: "/goals", labelKey: "navGoals", icon: TargetIcon },
];

/** Desktop sidebar: the tabs plus the screens kept off the phone's tab bar. */
export const SIDEBAR_ITEMS: NavItem[] = [
  ...TAB_ITEMS,
  { href: "/ledger", labelKey: "navLedger", icon: ReceiptTextIcon },
  { href: "/setup", labelKey: "navSetup", icon: SettingsIcon },
];

export function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export type TurnType = "turn-forward" | "turn-back";

/**
 * Which way the ledger's page turns when navigating between nav items: forward to a later item in
 * sidebar order, back to an earlier one. Null (no turn) within one item or off the nav.
 */
export function navDirection(from: string, to: string): TurnType | null {
  const index = (path: string) => {
    const p = path.split(/[?#]/)[0];
    return SIDEBAR_ITEMS.findIndex((i) => isActive(p, i.href));
  };
  const a = index(from);
  const b = index(to);
  if (a < 0 || b < 0 || a === b) return null;
  return b > a ? "turn-forward" : "turn-back";
}
