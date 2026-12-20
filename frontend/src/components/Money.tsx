import { formatMoney } from "@masroof/domain/money";
import type { Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** An EGP amount: grouped digits, isolated so mixed Arabic and English keep their order. */
export function Money({ value, lang, className }: { value: number; lang: Lang; className?: string }) {
  return <bdi className={cn("num whitespace-nowrap", className)}>{formatMoney(value, lang)}</bdi>;
}
