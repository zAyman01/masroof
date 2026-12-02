import { EXAMPLE_PROMPT_KEYS } from "@/lib/ask";
import type { Dict } from "@/lib/i18n";

/** Three tappable starters shown while the thread is empty. */
export function ExamplePrompts({ t, onPick }: { t: Dict; onPick: (text: string) => void }) {
  return (
    <section aria-labelledby="ask-examples" className="space-y-3">
      <h2 id="ask-examples" className="kicker">
        {t.askExamplesTitle}
      </h2>
      <ul className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {EXAMPLE_PROMPT_KEYS.map((k) => (
          <li key={k}>
            <button
              type="button"
              onClick={() => onPick(t[k])}
              className="min-h-11 w-full rounded-sm border border-dashed border-ink-2/50 bg-paper px-4 py-2 text-start font-hand text-xl text-blue outline-none transition-transform hover:-rotate-1 focus-visible:ring-3 focus-visible:ring-ring/50 motion-reduce:transition-none sm:w-auto"
            >
              {t[k]}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
