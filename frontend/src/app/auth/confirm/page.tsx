import { ConfirmAuthForm } from "@/components/ConfirmAuthForm";
import { resolveLang } from "@/lib/lang";

export const dynamic = "force-dynamic";

function firstString(v: string | string[] | undefined): string | undefined {
  return typeof v === "string" ? v : Array.isArray(v) ? v[0] : undefined;
}

export default async function ConfirmAuthPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const lang = await resolveLang();
  const params = await searchParams;
  const tokenHash = firstString(params.token_hash);
  const type = firstString(params.type);
  const code = firstString(params.code);
  const flow = firstString(params.flow);
  const next = firstString(params.next);
  const initialError = Boolean(firstString(params.error) || firstString(params.error_code));

  return (
    <ConfirmAuthForm
      initialLang={lang}
      tokenHash={tokenHash}
      type={type}
      code={code}
      flow={flow}
      next={next}
      initialError={initialError}
    />
  );
}
