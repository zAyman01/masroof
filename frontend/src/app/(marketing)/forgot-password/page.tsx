import { ForgotPasswordForm } from "@/components/ForgotPasswordForm";
import { dict } from "@/lib/i18n";
import { resolveLang } from "@/lib/lang";

export default async function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const lang = await resolveLang();
  const { expired } = await searchParams;
  return <ForgotPasswordForm t={dict(lang)} lang={lang} expired={expired === "1"} />;
}
