"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ImagePlusIcon, XIcon } from "lucide-react";
import { FieldError } from "@/components/FieldError";
import { CategoryPicker } from "@/components/CategoryPicker";
import { NumInput } from "@/components/NumInput";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { SpendingChannelPicker, type SpendingChannelOption } from "@/components/SpendingChannelPicker";
import { categoryForType, type CategoryOption } from "@/lib/category-options";
import { formToDraft, type Draft, type FormFields } from "@/lib/drafts";
import {
  MAX_RECEIPTS_PER_MESSAGE,
  RECEIPT_ACCEPT,
  ReceiptUploadError,
  uploadReceiptImage,
  type PendingReceipt,
} from "@/lib/evidence";
import type { Dict, Lang } from "@/lib/i18n";
import { safeUrl } from "@/lib/safe-url";
import { toast } from "sonner";

/** The typed form, as a clean modal sheet: the fallback when voice or the agent fails. Yields one draft for the thread. */
export function ManualEntrySheet({
  t,
  lang,
  categories,
  spendingChannels = [],
  defaultChannelId = null,
  today,
  open,
  onClose,
  onDraft,
}: {
  t: Dict;
  lang: Lang;
  categories: CategoryOption[];
  spendingChannels?: SpendingChannelOption[];
  /** The channel the user used last; new drafts start there instead of unassigned. */
  defaultChannelId?: number | null;
  today: string;
  open: boolean;
  onClose: () => void;
  onDraft: (draft: Draft, receiptIds: number[]) => void;
}) {
  const ids = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const firstOf = (kind: FormFields["type"]) => categoryForType(categories, kind);
  const blank = (): FormFields => ({ amount: "", type: "expense", categoryKey: firstOf("expense"), spendingChannelId: defaultChannelId, date: today, note: "" });
  const [form, setForm] = useState<FormFields>(blank);
  const [error, setError] = useState<string | null>(null);
  const [receipts, setReceipts] = useState<PendingReceipt[]>([]);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  async function addReceipts(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    const room = MAX_RECEIPTS_PER_MESSAGE - receipts.length;
    if (room <= 0) {
      toast.error(t.askPhotoLimit);
      return;
    }
    setUploading(true);
    try {
      for (const file of files.slice(0, room)) {
        try {
          const receipt = await uploadReceiptImage(file);
          setReceipts((r) => (r.length >= MAX_RECEIPTS_PER_MESSAGE ? r : [...r, receipt]));
        } catch (err) {
          toast.error(t[err instanceof ReceiptUploadError ? err.key : "errNetwork"]);
        }
      }
    } finally {
      setUploading(false);
    }
    if (files.length > room) toast.error(t.askPhotoLimit);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const draft = formToDraft(form);
    if (!draft) {
      setError(t.errAmount);
      return;
    }
    setError(null);
    setForm(blank());
    const receiptIds = receipts.map((r) => r.id);
    setReceipts([]);
    onDraft(draft, receiptIds);
  }

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      aria-labelledby={`${ids}-title`}
      className="m-auto max-h-[90dvh] w-[min(32rem,calc(100%-1.5rem))] overflow-hidden rounded-2xl border border-rule paper-stock p-0 text-ink shadow-[var(--shadow-2)] backdrop:bg-black/45 max-sm:mb-0 max-sm:max-h-[calc(100dvh-env(safe-area-inset-top)-1rem)] max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none"
    >
      <div className="flex max-h-[90dvh] flex-col max-sm:max-h-[calc(100dvh-env(safe-area-inset-top)-1rem)]">
        <header className="flex items-center justify-between gap-3 border-b border-rule px-5 py-4">
          <h2 id={`${ids}-title`} className="font-display text-xl font-bold text-ink">
            {t.askManualTitle}
          </h2>
          <Button type="button" variant="ghost" size="icon" className="size-11 rounded-full text-ink-2 hover:bg-paper-2" onClick={onClose}>
            <XIcon className="size-5" aria-hidden />
            <span className="sr-only">{t.cancel}</span>
          </Button>
        </header>

        <form
          data-lenis-prevent
          onSubmit={submit}
          noValidate
          className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto px-5 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:grid-cols-2"
        >
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor={`${ids}-amount`}>{t.amount}</Label>
            <NumInput
              id={`${ids}-amount`}
              lang={lang}
              className="num h-12 text-lg font-semibold"
              inputMode="decimal"
              placeholder={t.placeholderAmount}
              value={form.amount}
              aria-invalid={!!error}
              aria-describedby={error ? `${ids}-amount-err` : undefined}
              onChange={(amount) => setForm({ ...form, amount })}
            />
            <FieldError id={`${ids}-amount-err`} text={error ?? undefined} />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${ids}-type`}>{t.type}</Label>
            <NativeSelect
              id={`${ids}-type`}
              value={form.type}
              onChange={(e) => {
                const type = e.target.value as FormFields["type"];
                setForm({ ...form, type, categoryKey: firstOf(type) });
              }}
            >
              <option value="expense">{t.typeExpense}</option>
              <option value="income">{t.typeIncome}</option>
            </NativeSelect>
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${ids}-cat`}>{t.category}</Label>
            <CategoryPicker
              id={`${ids}-cat`}
              t={t}
              lang={lang}
              categories={categories}
              value={form.categoryKey}
              onChange={(categoryKey) => setForm({ ...form, categoryKey })}
              kind={form.type}
              nature="variable"
            />
          </div>
          {spendingChannels.length > 0 && (
            <SpendingChannelPicker
              id={`${ids}-spending-channel`}
              label={t.spendingChannel}
              unassignedLabel={t.unassigned}
              value={form.spendingChannelId ?? null}
              channels={spendingChannels}
              onChange={(spendingChannelId) => setForm({ ...form, spendingChannelId })}
            />
          )}
          <div className="space-y-2">
            <Label htmlFor={`${ids}-date`}>{t.date}</Label>
            <Input
              id={`${ids}-date`}
              type="date"
              className="num h-11"
              value={form.date}
              max={today}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${ids}-note`}>{t.note}</Label>
            <Input
              id={`${ids}-note`}
              className="h-11"
              placeholder={t.placeholderNote}
              value={form.note}
              maxLength={200}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
            />
          </div>
          <div className="space-y-2 rounded-lg border border-dashed border-rule bg-paper-2/40 p-3 sm:col-span-2">
            <Label className="text-xs font-bold text-ink-2">{t.receiptPhoto}</Label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileRef}
                type="file"
                accept={RECEIPT_ACCEPT}
                capture="environment"
                multiple
                className="hidden"
                onChange={(e) => void addReceipts(e)}
              />
              <Button
                type="button"
                variant="outline"
                className="h-11 bg-paper"
                onClick={() => fileRef.current?.click()}
                disabled={uploading || receipts.length >= MAX_RECEIPTS_PER_MESSAGE}
              >
                <ImagePlusIcon className="size-4" aria-hidden />
                {t.askAttachPhoto}
              </Button>
              {uploading && <span className="text-xs text-ink-2">{t.askPhotoUploading}</span>}
            </div>
            {receipts.length > 0 && (
              <ul className="flex flex-wrap gap-2 pt-1" aria-label={t.receiptPhotos}>
                {receipts.map((r) => (
                  <li key={r.id} className="group relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={safeUrl(r.url, { image: true })} alt="" className="size-16 rounded-md border border-rule object-cover" />
                    <button
                      type="button"
                      onClick={() => setReceipts((list) => list.filter((x) => x.id !== r.id))}
                      className="absolute -top-1.5 -end-1.5 grid size-6 place-items-center rounded-full border border-rule bg-paper text-ink shadow-[var(--shadow-1)] after:absolute after:-inset-2.5 hover:bg-paper-2"
                    >
                      <XIcon className="size-3" aria-hidden />
                      <span className="sr-only">{t.askPhotoRemove}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex flex-col-reverse gap-2.5 border-t border-rule pt-4 sm:col-span-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" className="h-11 sm:min-w-28" onClick={onClose}>
              {t.cancel}
            </Button>
            <Button type="submit" className="h-11 text-base sm:min-w-36">
              {t.review}
            </Button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
