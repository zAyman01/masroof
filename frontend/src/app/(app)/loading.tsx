"use client";

import { NotebookLoader } from "@/components/NotebookLoader";
import { useDict } from "@/lib/use-dict";

/** Shown only while a route's data loads. */
export default function Loading() {
  const t = useDict();
  return (
    <div className="grid min-h-[60vh] place-items-center">
      <NotebookLoader label={t.loaderFetching} />
    </div>
  );
}
