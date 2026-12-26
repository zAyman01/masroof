"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { ChatMessage } from "@/lib/chat";
import type { Dict } from "@/lib/i18n";
import { useAddLegacyPersonalMemoryMutation, usePersonalMemoryQuery } from "@/store/api";

export function LegacyMemoryPicker({ messages, t }: { messages: ChatMessage[]; t: Dict }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-3">
      <Button type="button" variant="outline" onClick={() => setOpen(!open)} aria-expanded={open}>
        {t.memorySelectLegacy}
      </Button>
      {open && <LegacyMemoryForm messages={messages} t={t} onClose={() => setOpen(false)} />}
    </div>
  );
}

function LegacyMemoryForm({ messages, t, onClose }: { messages: ChatMessage[]; t: Dict; onClose: () => void }) {
  const { data, isError, isFetching, refetch } = usePersonalMemoryQuery();
  const [add, { isLoading }] = useAddLegacyPersonalMemoryMutation();
  const [selected, setSelected] = useState("");
  const [draft, setDraft] = useState("");
  const choices = messages.filter((message) => message.role === "user" && message.text.trim());
  return (
    <form className="space-y-3 rounded-lg border border-rule p-4" onSubmit={async (event) => {
      event.preventDefault();
      const text = draft.trim();
      if (!data?.enabled || !selected || !text || text.length > 500 || isLoading) return;
      try {
        await add({ text }).unwrap();
        toast.success(t.memoryLegacySaved);
        onClose();
      } catch {
        toast.error(t.errSaveFailed);
      }
    }}>
      <p className="text-sm text-ink-2">{t.memoryLegacyHint}</p>
      {isError && !isFetching && (
        <Button type="button" variant="outline" onClick={() => void refetch()}>{t.retry}</Button>
      )}
      {data && !data.enabled && <p className="text-sm text-ink-2">{t.memoryDisabledHint}</p>}
      {choices.length === 0 ? <p className="text-sm text-ink-2">{t.memoryLegacyEmpty}</p> : (
        <>
          <label className="block space-y-1 text-sm">
            <span>{t.memoryLegacyMessage}</span>
            <select
              className="block w-full rounded-lg border border-rule bg-background p-2"
              value={selected}
              disabled={!data?.enabled || isLoading}
              onChange={(event) => {
                const id = event.target.value;
                setSelected(id);
                setDraft(choices.find((message) => message.id === id)?.text.slice(0, 500) ?? "");
              }}
            >
              <option value="">{t.memoryLegacyChoose}</option>
              {choices.map((message, index) => (
                <option key={message.id} value={message.id} dir="auto">
                  {index + 1}. {message.text.slice(0, 100)}
                </option>
              ))}
            </select>
          </label>
          {selected && (
            <label className="block space-y-1 text-sm">
              <span>{t.memoryLabel}</span>
              <textarea
                className="block min-h-20 w-full rounded-lg border border-rule bg-background p-3"
                dir="auto"
                maxLength={500}
                value={draft}
                disabled={!data?.enabled || isLoading}
                onChange={(event) => setDraft(event.target.value)}
              />
            </label>
          )}
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!data?.enabled || !selected || !draft.trim() || isLoading}>{t.memoryAdd}</Button>
        <Button type="button" variant="ghost" disabled={isLoading} onClick={onClose}>{t.cancel}</Button>
      </div>
    </form>
  );
}
