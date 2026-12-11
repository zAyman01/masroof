import { formatMoney } from "@masroof/domain/money";
import type { SpendingChannelOption } from "@/components/SpendingChannelPicker";
import type { Dict, Lang } from "@/lib/i18n";

export type ChannelTreeTransfer = { id: number; amount: number; fromChannelId: number; toChannelId: number };

export function ChannelTree({
  t,
  lang,
  channels,
  transfers,
  incomeReceivingChannelId,
  sourceRetained,
}: {
  t: Dict;
  lang: Lang;
  channels: SpendingChannelOption[];
  transfers: ChannelTreeTransfer[];
  incomeReceivingChannelId: number | null;
  sourceRetained: number;
}) {
  const sourceIds = [...new Set(transfers.map((transfer) => transfer.fromChannelId))];
  const roots = [...new Set([...sourceIds, ...(incomeReceivingChannelId === null ? [] : [incomeReceivingChannelId])])];
  const kindName = (id: number) => channels.find((channel) => channel.id === id)?.kindName ?? String(id);

  if (roots.length === 0) return <p className="border-y border-dashed border-rule py-4 font-hand text-xl text-ink-2">{t.noConfirmedSplits}</p>;

  return (
    <section className="space-y-3" aria-labelledby="channel-tree-title">
      <h2 id="channel-tree-title" className="font-display text-2xl font-bold">{t.channelTree}</h2>
      <ul className="space-y-4 font-hand text-xl leading-[1.8]" dir="auto">
        {roots.map((sourceId) => {
          const branches = transfers.filter((transfer) => transfer.fromChannelId === sourceId);
          return (
            <li key={sourceId}>
              <span className="text-ink-2">{t.channelIncome}</span>
              <ul className="ms-4 space-y-1 border-s border-dashed border-rule ps-4">
                <li>
                  <span aria-hidden className="me-2 text-margin">└─</span>
                  <bdi className="font-semibold">{kindName(sourceId)}</bdi>
                  <ul className="ms-6 space-y-1">
                    {branches.map((transfer) => (
                      <li key={transfer.id}>
                        <span aria-hidden className="me-2 text-margin">├─</span>
                        <bdi>{kindName(transfer.toChannelId)}</bdi>
                        <span className="num ms-2 font-sans text-sm">{formatMoney(transfer.amount, lang)}</span>
                      </li>
                    ))}
                    {incomeReceivingChannelId === sourceId && (
                      <li>
                        <span aria-hidden className="me-2 text-margin">└─</span>
                        {t.sourceRetained} <span className="num font-sans text-sm">{formatMoney(sourceRetained, lang)}</span>
                      </li>
                    )}
                    {branches.length === 0 && incomeReceivingChannelId !== sourceId && <li>{t.noConfirmedSplits}</li>}
                  </ul>
                </li>
              </ul>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-ink-2">{t.actualTransfersOnly}</p>
      <p className="text-xs text-ink-2">{t.recurringSplit} · {t.confirm} · {t.notBankTransfer}</p>
    </section>
  );
}
