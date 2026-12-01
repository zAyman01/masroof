import { LoginForm } from "@/components/LoginForm";
import { dict } from "@/lib/i18n";

export default function LoginPage() {
  // No profile before sign-in, so the app default language applies (the layout sets dir from it).
  return <LoginForm t={dict("ar")} />;
}
