import { Button } from "@/components/ui/button";

/** The quiet placeholder a section shows while its data is still arriving. */
export function LoadCard({ label }: { label: string }) {
  return (
    <section className="sheet ruled pad-margin space-y-3 py-6 pe-5" aria-busy aria-live="polite">
      <p className="text-ink-2">{label}</p>
    </section>
  );
}

/** The same section when the read failed: say so and offer the retry, never an empty form. */
export function LoadErrorCard({ message, retryLabel, onRetry }: { message: string; retryLabel: string; onRetry: () => void }) {
  return (
    <section className="sheet ruled pad-margin space-y-3 py-6 pe-5" role="alert">
      <p className="font-medium">{message}</p>
      <Button type="button" variant="outline" className="h-11" onClick={onRetry}>
        {retryLabel}
      </Button>
    </section>
  );
}
