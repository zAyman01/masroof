"use client";

import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import { useRouter } from "next/navigation";
import { Undo2Icon } from "lucide-react";
import { toast } from "sonner";
import { ConfirmCard } from "@/components/ConfirmCard";
import { Stamp } from "@/components/motion/Stamp";
import { Button } from "@/components/ui/button";
import { nextSaveState, type SaveCardState } from "@/lib/ask";
import type { CategoryOption } from "@/lib/category-options";
import type { SpendingChannelOption } from "@/components/SpendingChannelPicker";
import { type Draft, type EntrySource } from "@/lib/drafts";
import { fill } from "@/lib/insights";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";

/**
 * One-tap confirm inside the thread, drawn as a torn receipt. The ConfirmCard is the only write
 * path (Save). Once saved it collapses to a stamped line with Undo, which soft-deletes the saved
 * ids; dismissed drafts disappear.
 */
export function SaveCard({
  t,
  lang,
  drafts,
  source,
  categories,
  spendingChannels = [],
  defaultChannelId = null,
  today,
  evidenceIds = [],
  initialSavedIds,
  initialUndone = false,
  registerConfirm,
  onSaved: onSavedExternal,
  onUndone: onUndoneExternal,
}: {
  t: Dict;
  lang: Lang;
  drafts: Draft[];
  source: EntrySource;
  categories: CategoryOption[];
  spendingChannels?: SpendingChannelOption[];
  /** The channel the user used last; drafts that name none start there instead of unassigned. */
  defaultChannelId?: number | null;
  today: string;
  evidenceIds?: number[];
  initialSavedIds?: number[];
  initialUndone?: boolean;
  registerConfirm?: (confirm: (() => void) | null) => void;
  onSaved?: (ids: number[]) => void;
  onUndone?: (ids: number[]) => void;
}) {
  const router = useRouter();
  const [state, setState] = useState<SaveCardState>(() =>
    initialUndone ? "undone" : initialSavedIds?.length ? "saved" : "open",
  );
  const [dismissed, setDismissed] = useState(false);
  const [saved, setSaved] = useState<number[]>(() => initialSavedIds ?? []);
  const undoing = useRef(false);
  const confirmRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (state === "open") registerConfirm?.(() => confirmRef.current?.());
    else registerConfirm?.(null);
    return () => registerConfirm?.(null);
  }, [state, registerConfirm]);

  function onSaved(ids: number[]) {
    setSaved(ids);
    setState((s) => nextSaveState(nextSaveState(s, "tap"), "ok"));
    onSavedExternal?.(ids);
  }

  async function undo() {
    if (undoing.current) return;
    undoing.current = true;
    setState((s) => nextSaveState(s, "undo"));
    try {
      const result = await apiFetch("/api/entries/undo-batch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ids: saved }),
      });
      if (!result.ok) throw new Error("delete");
      setState((s) => nextSaveState(s, "undoOk"));
      onUndoneExternal?.(saved);
      router.refresh();
    } catch {
      toast.error(t.deleteFailed);
      undoing.current = false;
    }
  }

  if (dismissed) return null;
  if (state === "undone")
    return (
      <p role="status" className="text-sm text-ink-2">
        {t.askUndone}
      </p>
    );
  if (state === "saved")
    return (
      <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1">
        <span aria-hidden>
          <Stamp rotate={-8} className="text-lg">
            {t.savedStamp}
          </Stamp>
        </span>
        <p className="text-sm font-medium text-green">{fill(t.askSavedN, { n: localDigits(saved.length, lang) })}</p>
        <Button type="button" variant="ghost" size="sm" className="h-11" onClick={() => void undo()}>
          <Undo2Icon className="rtl:-scale-x-100" aria-hidden />
          {t.undo}
        </Button>
      </div>
    );
  return (
    <div className="torn paper-stock max-w-xl px-4 pt-4 pb-7 shadow-[var(--shadow-2)] sm:px-5">
      <ConfirmCard
        t={t}
        lang={lang}
        drafts={drafts}
        source={source}
        categories={categories}
        spendingChannels={spendingChannels}
        defaultChannelId={defaultChannelId}
        today={today}
        evidenceIds={evidenceIds}
        compact
        registerConfirm={(fn) => {
          confirmRef.current = fn;
        }}
        onCancel={() => {
          registerConfirm?.(null);
          setDismissed(true);
        }}
        onSaved={onSaved}
      />
    </div>
  );
}
