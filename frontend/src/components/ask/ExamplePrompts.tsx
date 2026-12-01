import { EXAMPLE_PROMPT_KEYS } from "@/lib/ask";
import type { Dict } from "@/lib/i18n";

/** Three tappable starters shown while the thread is empty. */
export function ExamplePrompts({ t, onPick }: { t: Dict; onPick: (text: string) => void }) {
  return (
    <section aria-labelledby="ask-examples" className="space-y-3">
      <h2 id="ask-examples" className="text-sm font-medium text-muted-foreground">
        {t.askExamplesTitle}
      </h2>
      <ul className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {EXAMPLE_PROMPT_KEYS.map((k) => (
          <li key={k}>
            <button
              type="button"
              onClick={() => onPick(t[k])}
              className="min-h-11 w-full rounded-2xl bg-card px-4 py-2 text-start text-sm ring-1 ring-border outline-none transition-colors hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring/50 sm:w-auto"
            >
              {t[k]}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
