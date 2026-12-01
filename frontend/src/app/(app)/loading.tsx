import { ViewTransition } from "react";
import { NotebookLoader } from "@/components/NotebookLoader";
import { dict } from "@/lib/i18n";
import { resolveLang } from "@/lib/lang";

/** Shown only while a route's server data loads; slides down and out when the page arrives. */
export default async function Loading() {
  const t = dict(await resolveLang());
  return (
    <ViewTransition exit="slide-down" default="none">
      <div className="grid min-h-[60vh] place-items-center">
        <NotebookLoader label={t.loaderFetching} />
      </div>
    </ViewTransition>
  );
}
