"use client";

import { useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import { useRouter } from "next/navigation";
import { CheckCircle2Icon, Undo2Icon } from "lucide-react";
import { toast } from "sonner";
import { ConfirmCard } from "@/components/ConfirmCard";
import { Button } from "@/components/ui/button";
import { nextSaveState, type SaveCardState } from "@/lib/ask";
import type { CategoryOption } from "@/lib/category-options";
import { type Draft, type EntrySource } from "@/lib/drafts";
import { fill } from "@/lib/insights";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";

/**
 * One-tap confirm inside the thread. The ConfirmCard is the only write path (Save). Once saved it
 * collapses to a line with Undo, which soft-deletes the saved ids; dismissed drafts disappear.
 */
export function SaveCard({
  t,
  lang,
  drafts,
  source,
  categories,
  today,
}: {
  t: Dict;
  lang: Lang;
  drafts: Draft[];
  source: EntrySource;
  categories: CategoryOption[];
  today: string;
}) {
  const router = useRouter();
  const [state, setState] = useState<SaveCardState>("open");
  const [dismissed, setDismissed] = useState(false);
  const [saved, setSaved] = useState<number[]>([]);
  const undoing = useRef(false);

  function onSaved(ids: number[]) {
    setSaved(ids);
    setState((s) => nextSaveState(nextSaveState(s, "tap"), "ok"));
  }

  async function undo() {
    if (undoing.current) return;
    undoing.current = true;
    setState((s) => nextSaveState(s, "undo"));
    try {
      const results = await Promise.all(saved.map((id) => apiFetch(`/api/entries/${id}`, { method: "DELETE" })));
      if (results.some((r) => !r.ok)) throw new Error("delete");
      setState((s) => nextSaveState(s, "undoOk"));
      router.refresh();
    } catch {
      toast.error(t.deleteFailed);
      undoing.current = false;
    }
  }

  if (dismissed) return null;
  if (state === "undone")
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {t.askUndone}
      </p>
    );
  if (state === "saved")
    return (
      <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-card px-4 py-2 ring-1 ring-border">
        <p className="flex items-center gap-2 text-sm font-medium text-primary">
          <CheckCircle2Icon className="size-4" aria-hidden />
          {fill(t.askSavedN, { n: localDigits(saved.length, lang) })}
        </p>
        <Button type="button" variant="ghost" size="sm" className="h-11" onClick={() => void undo()}>
          <Undo2Icon aria-hidden />
          {t.undo}
        </Button>
      </div>
    );
  return (
    <div className="rounded-2xl bg-paper p-3 sm:p-4">
      <ConfirmCard
        t={t}
        lang={lang}
        drafts={drafts}
        source={source}
        categories={categories}
        today={today}
        compact
        onCancel={() => setDismissed(true)}
        onSaved={onSaved}
      />
    </div>
  );
}
