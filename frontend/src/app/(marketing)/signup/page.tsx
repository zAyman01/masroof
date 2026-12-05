import { SignupForm } from "@/components/SignupForm";
import { dict } from "@/lib/i18n";
import { resolveLang } from "@/lib/lang";

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const lang = await resolveLang();
  const { next } = await searchParams;
  return <SignupForm t={dict(lang)} lang={lang} next={typeof next === "string" ? next : undefined} />;
}
