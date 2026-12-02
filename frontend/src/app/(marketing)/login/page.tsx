import { LoginForm } from "@/components/LoginForm";
import { dict } from "@/lib/i18n";
import { resolveLang } from "@/lib/lang";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  // Signed out: the language is the marketing cookie, else Arabic.
  const lang = await resolveLang();
  // /auth/confirm sends a rejected or expired email link back here with ?link=failed.
  const { link, next } = await searchParams;
  return (
    <LoginForm
      t={dict(lang)}
      lang={lang}
      linkFailed={link === "failed"}
      next={typeof next === "string" ? next : undefined}
    />
  );
}
