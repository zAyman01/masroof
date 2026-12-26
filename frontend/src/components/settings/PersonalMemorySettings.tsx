"use client";

import { useState } from "react";
import { toast } from "sonner";
import { LoadCard, LoadErrorCard } from "@/components/LoadCard";
import { Button } from "@/components/ui/button";
import type { Dict } from "@/lib/i18n";
import {
  type PersonalMemory,
  usePersonalMemoryQuery,
  useAddPersonalMemoryMutation,
  useEditPersonalMemoryMutation,
  useDeletePersonalMemoryMutation,
  useClearPersonalMemoryMutation,
  useSetPersonalMemoryEnabledMutation,
} from "@/store/api";

const sourceLabels = {
  settings: "memorySourceSettings",
  explicit: "memorySourceExplicit",
  inferred: "memorySourceInferred",
  legacy: "memorySourceLegacy",
} as const;

export function PersonalMemorySettings({ t }: { t: Dict }) {
  const { data, isError, isFetching, refetch } = usePersonalMemoryQuery();
  const [add] = useAddPersonalMemoryMutation();
  const [edit] = useEditPersonalMemoryMutation();
  const [remove] = useDeletePersonalMemoryMutation();
  const [clear] = useClearPersonalMemoryMutation();
  const [setEnabled] = useSetPersonalMemoryEnabledMutation();
  const [draft, setDraft] = useState("");
  const [confirm, setConfirm] = useState<string | "all" | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    try {
      await action();
      return true;
    } catch {
      toast.error(t.errSaveFailed);
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (!data) {
    return isError && !isFetching
      ? <LoadErrorCard message={t.loadFailed} retryLabel={t.retry} onRetry={() => void refetch()} />
      : <LoadCard label={t.memoryTitle} />;
  }

  return (
    <section className="sheet ruled pad-margin space-y-5 py-6 pe-5" aria-labelledby="personal-memory-title">
      <div className="space-y-1">
        <h2 id="personal-memory-title" className="font-display text-2xl font-bold">{t.memoryTitle}</h2>
        <p className="text-sm text-ink-2">{t.memoryHint}</p>
      </div>
      <label className="flex min-h-11 items-center gap-3 font-medium">
        <input
          type="checkbox"
          className="size-5 accent-primary"
          checked={data.enabled}
          disabled={busy}
          onChange={(event) => {
            const enabled = event.target.checked;
            void run(() => setEnabled({ enabled }).unwrap());
          }}
        />
        {t.memoryEnabled}
      </label>
      {!data.enabled && <p className="text-sm text-ink-2">{t.memoryDisabledHint}</p>}

      {data.memories.length === 0 ? <p className="text-sm text-ink-2">{t.memoryEmpty}</p> : (
        <ul className="space-y-4">
          {data.memories.map((memory) => (
            <li key={memory.id} className="space-y-3 border-b border-dashed border-rule pb-4">
              <MemoryEntry
                memory={memory}
                t={t}
                busy={busy}
                onSave={(text) => run(() => edit({ id: memory.id, text }).unwrap())}
                onDelete={() => setConfirm(memory.id)}
              />
              {confirm === memory.id && (
                <ConfirmMemory
                  t={t}
                  message={t.memoryConfirmDelete}
                  busy={busy}
                  onCancel={() => setConfirm(null)}
                  onConfirm={async () => {
                    if (await run(() => remove(memory.id).unwrap())) setConfirm(null);
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}

      <form className="space-y-2" onSubmit={async (event) => {
        event.preventDefault();
        const text = draft.trim();
        if (!text || busy || !data.enabled) return;
        if (await run(() => add({ text }).unwrap())) setDraft("");
      }}>
        <label htmlFor="new-personal-memory" className="text-sm font-medium">{t.memoryLabel}</label>
        <textarea
          id="new-personal-memory"
          className="block min-h-20 w-full rounded-lg border border-rule bg-background p-3 text-sm"
          value={draft}
          maxLength={500}
          disabled={!data.enabled || busy}
          placeholder={t.memoryPlaceholder}
          onChange={(event) => setDraft(event.target.value)}
        />
        <Button type="submit" disabled={busy || !data.enabled || !draft.trim()}>{t.memoryAdd}</Button>
      </form>
      {data.memories.length > 0 && (
        confirm === "all" ? (
          <ConfirmMemory
            t={t}
            message={t.memoryConfirmClear}
            busy={busy}
            onCancel={() => setConfirm(null)}
            onConfirm={async () => {
              if (await run(() => clear().unwrap())) setConfirm(null);
            }}
          />
        ) : (
          <Button type="button" variant="destructive" disabled={busy} onClick={() => setConfirm("all")}>
            {t.memoryClear}
          </Button>
        )
      )}
    </section>
  );
}

function MemoryEntry({ memory, t, busy, onSave, onDelete }: {
  memory: PersonalMemory;
  t: Dict;
  busy: boolean;
  onSave: (text: string) => Promise<boolean>;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(memory.text);

  return (
    <>
      {editing ? (
        <form className="space-y-2" onSubmit={async (event) => {
          event.preventDefault();
          if (draft.trim() && !busy && await onSave(draft.trim())) setEditing(false);
        }}>
          <textarea
            aria-label={t.memoryLabel}
            className="block min-h-20 w-full rounded-lg border border-rule bg-background p-3 text-sm"
            value={draft}
            maxLength={500}
            onChange={(event) => setDraft(event.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy || !draft.trim() || draft.trim() === memory.text}>{t.save}</Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setEditing(false)}>{t.cancel}</Button>
          </div>
        </form>
      ) : (
        <>
          <p className="whitespace-pre-wrap break-words text-sm" dir="auto">{memory.text}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => {
              setDraft(memory.text);
              setEditing(true);
            }}>{t.memoryEdit}</Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={onDelete}>{t.delete}</Button>
          </div>
        </>
      )}
      <p className="text-xs text-ink-2">{t.memorySource} · {t[sourceLabels[memory.source]]}</p>
      {memory.sources.length > 0 && (
        <details className="text-xs text-ink-2">
          <summary className="cursor-pointer">{t.memoryConversations} ({memory.sources.length})</summary>
          <ul className="ps-4">
            {memory.sources.map(({ conversationId }, index) => (
              <li key={`${conversationId}-${index}`} dir="ltr">{conversationId}</li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function ConfirmMemory({ t, message, busy, onCancel, onConfirm }: {
  t: Dict;
  message: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="space-y-2 rounded-lg border border-rule p-3">
      <p role="alert" className="text-sm">{message}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="destructive" disabled={busy} onClick={onConfirm}>{t.delete}</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>{t.cancel}</Button>
      </div>
    </div>
  );
}
