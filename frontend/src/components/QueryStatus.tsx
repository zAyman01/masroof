import { Button } from "@/components/ui/button";
import { dict, type Lang } from "@/lib/i18n";

type RequestState = {
  currentData?: unknown;
  isError: boolean;
  refetch: () => unknown;
};

type QueryList = readonly (readonly [label: string, query: RequestState])[];

export function QueryStatus({ lang, requests }: { lang: Lang; requests: QueryList }) {
  const t = dict(lang);
  const failed = requests.filter(([, query]) => query.isError);
  if (failed.length === 0) {
    return requests.some(([, query]) => query.currentData === undefined)
      ? <p role="status" className="py-4 text-ink-2">{t.ledgerLoading}</p>
      : null;
  }

  const sections = failed.map(([label]) => label).join(lang === "ar" ? "، " : ", ");
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 border-y border-rule py-4">
      <p className="text-margin">{lang === "ar" ? "تعذّر تحميل" : "Couldn't load"} {sections}</p>
      <Button type="button" variant="outline" className="h-11" onClick={() => failed.forEach(([, query]) => void query.refetch())}>
        {t.retry}
      </Button>
    </div>
  );
}
