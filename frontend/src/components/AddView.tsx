"use client";

import { useId, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import { useRouter } from "next/navigation";
import { Loader2Icon } from "lucide-react";
import type { Draft } from "@/lib/drafts";
import { ConfirmCard } from "@/components/ConfirmCard";
import { Recorder } from "@/components/Recorder";
import { FieldError } from "@/components/FieldError";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { catName, type CategoryOption } from "@/lib/category-options";
import { formToDraft, parseErrorAction, type EntrySource, type FormFields } from "@/lib/drafts";
import type { Dict, Lang } from "@/lib/i18n";

type Tab = "voice" | "text" | "form";
type Review = { key: number; drafts: Draft[]; source: EntrySource };

let reviewKey = 0;

export function AddView({
  t,
  lang,
  categories,
  today,
}: {
  t: Dict;
  lang: Lang;
  categories: CategoryOption[];
  today: string;
}) {
  const router = useRouter();
  const ids = useId();
  const [tab, setTab] = useState<Tab>("voice");
  const [text, setText] = useState("");
  const [processing, setProcessing] = useState(false);
  // Synchronous guard: a second submit in the same frame still sees processing === false.
  const parsingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const firstOf = (kind: FormFields["type"]) => categories.find((c) => c.kind === kind)?.key ?? "";
  const [form, setForm] = useState<FormFields>({
    amount: "",
    type: "expense",
    categoryKey: firstOf("expense"),
    date: today,
    note: "",
  });
  const [formError, setFormError] = useState<string | null>(null);

  async function parse(body: FormData | { text: string }, source: EntrySource) {
    if (parsingRef.current) return;
    parsingRef.current = true;
    setProcessing(true);
    setError(null);
    try {
      const res =
        body instanceof FormData
          ? await apiFetch("/api/parse", { method: "POST", body })
          : await apiFetch("/api/parse", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(body),
            });
      if (!res.ok) {
        const action = parseErrorAction(res.status);
        if (action.kind === "setup") {
          router.push("/setup");
          return;
        }
        setError(t[action.key]);
        return;
      }
      const data = (await res.json()) as { drafts: Draft[] };
      if (!data.drafts?.length) {
        setError(t.noDrafts);
        return;
      }
      setReview({ key: ++reviewKey, drafts: data.drafts, source });
    } catch {
      setError(t.errNetwork);
    } finally {
      parsingRef.current = false;
      setProcessing(false);
    }
  }

  function onAudio(audio: Blob) {
    const fd = new FormData();
    const ext = audio.type.includes("ogg") ? "ogg" : "webm";
    fd.append("audio", audio, `voice.${ext}`);
    void parse(fd, "voice");
  }

  function onTranscript(transcript: string) {
    // Web Speech fallback: show the words on the Text tab and parse them as text.
    setText(transcript);
    setTab("text");
    void parse({ text: transcript }, "voice");
  }

  function submitText(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || parsingRef.current) return;
    void parse({ text: text.trim() }, "text");
  }

  function submitForm(e: React.FormEvent) {
    e.preventDefault();
    const draft = formToDraft(form);
    if (!draft) {
      setFormError(t.errAmount);
      return;
    }
    setFormError(null);
    setReview({ key: ++reviewKey, drafts: [draft], source: "form" });
  }

  const formOptions = categories.filter((c) => c.kind === form.type);

  if (review) {
    return (
      <ConfirmCard
        key={review.key}
        t={t}
        lang={lang}
        drafts={review.drafts}
        source={review.source}
        categories={categories}
        today={today}
        onCancel={() => setReview(null)}
      />
    );
  }

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold leading-snug sm:text-3xl">{t.addTitle}</h1>
        <p className="max-w-prose text-muted-foreground">{t.addIntro}</p>
      </header>

      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="gap-5">
        <TabsList className="grid h-11! w-full grid-cols-3 rounded-xl bg-secondary p-1">
          <TabsTrigger value="voice" className="rounded-lg text-sm">
            {t.tabVoice}
          </TabsTrigger>
          <TabsTrigger value="text" className="rounded-lg text-sm">
            {t.tabText}
          </TabsTrigger>
          <TabsTrigger value="form" className="rounded-lg text-sm">
            {t.tabForm}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="voice" className="rounded-2xl bg-card p-5 ring-1 ring-border">
          <Recorder t={t} lang={lang} disabled={processing} onAudio={onAudio} onTranscript={onTranscript} />
        </TabsContent>

        <TabsContent value="text" className="rounded-2xl bg-card p-5 ring-1 ring-border">
          <form onSubmit={submitText} className="space-y-4">
            <Label htmlFor={`${ids}-text`}>{t.textLabel}</Label>
            <textarea
              id={`${ids}-text`}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t.textPlaceholder}
              maxLength={1000}
              rows={3}
              className="w-full resize-y rounded-lg border border-input bg-card px-3 py-2.5 text-base leading-relaxed outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            />
            <Button type="submit" className="h-12 w-full text-base" disabled={processing || !text.trim()}>
              {t.analyze}
            </Button>
          </form>
        </TabsContent>

        <TabsContent value="form" className="rounded-2xl bg-card p-5 ring-1 ring-border">
          <form onSubmit={submitForm} noValidate className="grid grid-cols-2 gap-4">
            <div className="col-span-2 space-y-2">
              <Label htmlFor={`${ids}-amount`}>{t.amount}</Label>
              <Input
                id={`${ids}-amount`}
                className="num h-12 text-lg font-semibold"
                inputMode="decimal"
                value={form.amount}
                aria-invalid={!!formError}
                aria-describedby={formError ? `${ids}-amount-err` : undefined}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
              />
              <FieldError id={`${ids}-amount-err`} text={formError ?? undefined} />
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
              <NativeSelect
                id={`${ids}-cat`}
                value={form.categoryKey}
                onChange={(e) => setForm({ ...form, categoryKey: e.target.value })}
              >
                {formOptions.map((c) => (
                  <option key={c.key} value={c.key}>
                    {catName(c, lang)}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="col-span-2 space-y-2 sm:col-span-1">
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
            <div className="col-span-2 space-y-2 sm:col-span-1">
              <Label htmlFor={`${ids}-note`}>{t.note}</Label>
              <Input
                id={`${ids}-note`}
                className="h-11"
                value={form.note}
                maxLength={200}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
              />
            </div>
            <Button type="submit" className="col-span-2 h-12 text-base">
              {t.review}
            </Button>
          </form>
        </TabsContent>
      </Tabs>

      <div aria-live="polite" className="min-h-6">
        {processing && (
          <p className="flex items-center justify-center gap-2 font-medium text-primary">
            <Loader2Icon className="size-5 animate-spin" aria-hidden />
            {t.processing}
          </p>
        )}
        {error && !processing && (
          <p role="alert" className="rounded-xl bg-flag-soft px-4 py-3 text-sm font-medium text-flag">
            {error}{" "}
            {tab !== "form" && (
              <button
                type="button"
                className="underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setTab("form")}
              >
                {t.tabForm}
              </button>
            )}
          </p>
        )}
      </div>
    </div>
  );
}
