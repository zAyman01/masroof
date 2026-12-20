import { BookOpenIcon, HomeIcon, LightbulbIcon, ListTreeIcon, MessageCircleIcon, ReceiptTextIcon, SettingsIcon, TargetIcon, type LucideIcon } from "lucide-react";
import type { DictKey } from "./i18n";

export type NavItem = { href: string; labelKey: DictKey; icon: LucideIcon; primary?: true };

/**
 * Phone tab bar: the five daily screens. Channels is here even before the first
 * channel exists: its page explains what it is for and opens the setup.
 * Insights and Settings live in the top bar's menu (and the desktop sidebar).
 */
export const TAB_ITEMS: NavItem[] = [
  { href: "/dashboard", labelKey: "navHome", icon: HomeIcon },
  { href: "/ledger", labelKey: "navLedger", icon: ReceiptTextIcon },
  { href: "/ask", labelKey: "navAsk", icon: MessageCircleIcon, primary: true },
  { href: "/channels", labelKey: "navChannels", icon: ListTreeIcon },
  { href: "/goals", labelKey: "navGoals", icon: TargetIcon },
];

/** Desktop sidebar: the tabs plus the screens that do not fit on a phone bar. */
export const SIDEBAR_ITEMS: NavItem[] = [
  ...TAB_ITEMS,
  { href: "/daftar", labelKey: "navDaftar", icon: BookOpenIcon },
  { href: "/insights", labelKey: "navInsights", icon: LightbulbIcon },
  { href: "/settings", labelKey: "navSetup", icon: SettingsIcon },
];

export function navigationItems(): NavItem[] {
  return SIDEBAR_ITEMS;
}

export function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export type TurnType = "turn-forward" | "turn-back";

/**
 * Which way the ledger's page turns when navigating between nav items: forward to a later item in
 * sidebar order, back to an earlier one. Null (no turn) within one item or off the nav.
 */
export function navDirection(from: string, to: string): TurnType | null {
  const items = navigationItems();
  const index = (path: string) => {
    const p = path.split(/[?#]/)[0];
    return items.findIndex((i) => isActive(p, i.href));
  };
  const a = index(from);
  const b = index(to);
  if (a < 0 || b < 0 || a === b) return null;
  return b > a ? "turn-forward" : "turn-back";
}
