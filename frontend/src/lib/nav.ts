import { HomeIcon, LightbulbIcon, ListTreeIcon, MessageCircleIcon, ReceiptTextIcon, SettingsIcon, TargetIcon, type LucideIcon } from "lucide-react";
import type { DictKey } from "./i18n";

export type NavItem = { href: string; labelKey: DictKey; icon: LucideIcon; primary?: true };

/** Bottom tab bar: every top-level screen, five, with Ask raised in the centre. Settings lives in the top bar's menu. */
export const TAB_ITEMS: NavItem[] = [
  { href: "/dashboard", labelKey: "navHome", icon: HomeIcon },
  { href: "/ledger", labelKey: "navLedger", icon: ReceiptTextIcon },
  { href: "/ask", labelKey: "navAsk", icon: MessageCircleIcon, primary: true },
  { href: "/insights", labelKey: "navInsights", icon: LightbulbIcon },
  { href: "/goals", labelKey: "navGoals", icon: TargetIcon },
];

/** Desktop sidebar: the tabs plus settings. */
export const SIDEBAR_ITEMS: NavItem[] = [...TAB_ITEMS, { href: "/setup", labelKey: "navSetup", icon: SettingsIcon }];

export function navigationItems(hasSpendingChannels: boolean): NavItem[] {
  if (!hasSpendingChannels) return SIDEBAR_ITEMS;
  return [...SIDEBAR_ITEMS.slice(0, -1), { href: "/channels", labelKey: "navChannels", icon: ListTreeIcon }, ...SIDEBAR_ITEMS.slice(-1)];
}

export function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export type TurnType = "turn-forward" | "turn-back";

/**
 * Which way the ledger's page turns when navigating between nav items: forward to a later item in
 * sidebar order, back to an earlier one. Null (no turn) within one item or off the nav.
 */
export function navDirection(from: string, to: string, hasSpendingChannels = false): TurnType | null {
  const items = navigationItems(hasSpendingChannels);
  const index = (path: string) => {
    const p = path.split(/[?#]/)[0];
    return items.findIndex((i) => isActive(p, i.href));
  };
  const a = index(from);
  const b = index(to);
  if (a < 0 || b < 0 || a === b) return null;
  return b > a ? "turn-forward" : "turn-back";
}
