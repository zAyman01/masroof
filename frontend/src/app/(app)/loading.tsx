import { NotebookLoader } from "@/components/NotebookLoader";
import { dict } from "@/lib/i18n";
import { resolveLang } from "@/lib/lang";

/** Shown only while a route's server data loads. */
export default async function Loading() {
  const t = dict(await resolveLang());
  return (
    <div className="grid min-h-[60vh] place-items-center">
      <NotebookLoader label={t.loaderFetching} />
    </div>
  );
}
