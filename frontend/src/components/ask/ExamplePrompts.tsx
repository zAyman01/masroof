import { MessageCircleQuestionIcon, NotebookPenIcon } from "lucide-react";
import type { Dict, DictKey } from "@/lib/i18n";

const GROUPS = [
  { title: "askLogTitle", icon: NotebookPenIcon, keys: ["askExample1", "askExample2"] },
  { title: "askAskTitle", icon: MessageCircleQuestionIcon, keys: ["askExample3", "askExample4", "askExampleGoal"] },
] as const satisfies { title: DictKey; icon: unknown; keys: readonly DictKey[] }[];

/** Starters while the thread is empty: two to log, two to ask. A tap sends it as typed text. */
export function ExamplePrompts({ t, onPick }: { t: Dict; onPick: (text: string) => void }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {GROUPS.map(({ title, icon: Icon, keys }) => (
        <section key={title} aria-labelledby={`ask-${title}`} className="grid content-start gap-2">
          <h2 id={`ask-${title}`} className="inline-flex items-center gap-2 text-sm font-bold text-ink-2">
            <Icon className="size-4 text-green" aria-hidden />
            {t[title]}
          </h2>
          <ul className="grid gap-2">
            {keys.map((k) => (
              <li key={k}>
                <button
                  type="button"
                  onClick={() => onPick(t[k])}
                  className="min-h-12 w-full rounded-lg border border-rule bg-paper px-4 py-2.5 text-start font-hand text-lg text-blue outline-none transition-[transform,border-color,background-color] duration-200 hover:-translate-y-0.5 hover:border-green/50 hover:bg-green-soft/40 focus-visible:ring-3 focus-visible:ring-ring/50 active:translate-y-0 motion-reduce:transition-none"
                >
                  {t[k]}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
