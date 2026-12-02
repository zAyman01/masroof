import { LoginForm } from "@/components/LoginForm";
import { dict } from "@/lib/i18n";
import { resolveLang } from "@/lib/lang";

export default async function LoginPage() {
  // Signed out: the language is the marketing cookie, else Arabic.
  const lang = await resolveLang();
  return <LoginForm t={dict(lang)} lang={lang} />;
}
