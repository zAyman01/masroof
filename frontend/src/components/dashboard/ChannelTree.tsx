import { formatMoney } from "@masroof/domain/money";
import { buildChannelTree, treeGeometry, type ChannelOverview, type ChannelTreeBranch, type ChannelTreeModel } from "@/lib/channels";
import type { Dict, Lang } from "@/lib/i18n";

const FONT_AMOUNT = 15;
const OFFSHOOT_GAP = 18;

/** The hand-drawn notebook tree: one trunk (the Income Receiving Channel) feeding every branch. */
export function ChannelTree({ t, lang, overview }: { t: Dict; lang: Lang; overview: ChannelOverview }) {
  const tree = buildChannelTree(overview);
  if (!tree) return <p className="border-y border-dashed border-rule py-4 font-hand text-xl text-ink-2">{t.noIncomeSourceYet}</p>;

  const money = (amount: number) => formatMoney(amount, lang);
  const direction = lang === "ar" ? "rtl" : "ltr";

  return (
    <section className="space-y-4" aria-labelledby="channel-tree-title">
      <div className="space-y-1">
        <h2 id="channel-tree-title" className="font-display text-2xl font-bold">
          {t.channelTree}
        </h2>
        <p className="text-sm text-ink-2">{t.channelTreeHint}</p>
      </div>

      <div className="hidden text-ink sm:block">
        <NotebookTree tree={tree} t={t} money={money} direction={direction} />
      </div>
      <div className="sm:hidden">
        <NotebookList tree={tree} t={t} money={money} />
      </div>

      {tree.otherTransfers.length > 0 && (
        <div className="space-y-1 border-t border-dashed border-rule pt-3">
          <h3 className="kicker text-sm">{t.otherTransfers}</h3>
          <ul className="space-y-1 font-hand text-lg">
            {tree.otherTransfers.map((transfer) => (
              <li key={transfer.id}>
                <bdi>{transfer.fromKindName}</bdi> <span aria-hidden>→</span> <bdi>{transfer.toKindName}</bdi>
                <span className="num ms-2 font-sans text-sm">{money(transfer.amount)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="text-xs text-ink-2">{t.treeNotes}</p>
    </section>
  );
}

function NotebookTree({
  tree,
  t,
  money,
  direction,
}: {
  tree: ChannelTreeModel;
  t: Dict;
  money: (amount: number) => string;
  direction: "ltr" | "rtl";
}) {
  const geometry = treeGeometry(tree.branches.length, direction);
  const anchor = direction === "ltr" ? "start" : "end";
  const sourceLabelX = geometry.trunkX + geometry.sign * 6;
  const sourceAnchor = direction === "ltr" ? "start" : "end";

  return (
    <svg
      viewBox={`0 0 ${geometry.width} ${geometry.height}`}
      className="h-auto w-full max-w-3xl"
      role="img"
      aria-label={t.channelTreeLabel}
    >
      <title>{t.channelTree}</title>
      <desc>{t.channelTreeHint}</desc>

      {/* The trunk. */}
      <path
        d={`M ${geometry.trunkX} ${geometry.trunkTop} L ${geometry.trunkX} ${geometry.trunkBottom}`}
        fill="none"
        stroke="currentColor"
        strokeWidth={3}
        strokeLinecap="round"
        opacity={0.85}
      />
      <circle cx={geometry.trunkX} cy={geometry.trunkBottom} r={4} fill="currentColor" opacity={0.85} />

      {/* The source: where the money lands. */}
      <g className="text-green">
        <text
          x={sourceLabelX}
          y={geometry.trunkTop - 18}
          textAnchor={sourceAnchor}
          direction={direction}
          className="font-hand"
          fontSize={22}
          fontWeight={600}
          fill="currentColor"
        >
          {tree.source.kindName}
        </text>
        <text
          x={sourceLabelX}
          y={geometry.trunkTop + 2}
          textAnchor={sourceAnchor}
          direction={direction}
          className="num"
          fontSize={FONT_AMOUNT}
          fill="currentColor"
          opacity={0.8}
        >
          {t.channelIncome} · {money(tree.source.income)}
        </text>
      </g>

      {tree.branches.map((branch, index) => {
        const row = geometry.rows[index]!;
        const retained = branch.channelId === null;
        return (
          <g key={branch.channelId ?? "retained"}>
            <path
              d={row.path}
              fill="none"
              stroke="currentColor"
              strokeWidth={retained ? 1.6 : 2}
              strokeLinecap="round"
              strokeDasharray={retained ? "5 6" : undefined}
              opacity={retained ? 0.55 : 0.8}
            />
            <text
              x={row.labelX}
              y={row.y + 2}
              textAnchor={anchor}
              direction={direction}
              className="font-hand"
              fontSize={retained ? 18 : 20}
              fill="currentColor"
              opacity={retained ? 0.75 : 1}
            >
              {retained ? t.sourceRetained : branch.kindName}
            </text>
            <text
              x={row.labelX}
              y={row.y + FONT_AMOUNT + 8}
              textAnchor={anchor}
              direction={direction}
              fontSize={FONT_AMOUNT}
              fill="currentColor"
              opacity={0.75}
            >
              {money(branch.amount)}
              {!retained && branch.requested !== null && branch.requested > branch.amount ? ` · ${t.requestedAmount} ${money(branch.requested)}` : ""}
            </text>
            {branch.transfers.map((transfer, transferIndex) => (
              <Offshoot
                key={transfer.id}
                x={row.tipX}
                y={row.y + 12 + transferIndex * OFFSHOOT_GAP}
                sign={geometry.sign}
                anchor={anchor}
                direction={direction}
                text={`${t.transferOffshoot} ${money(transfer.amount)}`}
              />
            ))}
          </g>
        );
      })}
    </svg>
  );
}

/** A short dashed stem leaving a branch for a manual Channel Transfer. */
function Offshoot({
  x,
  y,
  sign,
  anchor,
  direction,
  text,
}: {
  x: number;
  y: number;
  sign: 1 | -1;
  anchor: "start" | "end";
  direction: "ltr" | "rtl";
  text: string;
}) {
  return (
    <g opacity={0.6}>
      <path d={`M ${x} ${y} q ${sign * 10} 8, ${sign * 20} 14`} fill="none" stroke="currentColor" strokeWidth={1.2} strokeLinecap="round" strokeDasharray="3 4" />
      <text x={x + sign * 26} y={y + 16} textAnchor={anchor} direction={direction} fontSize={12} fill="currentColor">
        {text}
      </text>
    </g>
  );
}

/** The same tree as an indented list, for narrow screens. */
function NotebookList({ tree, t, money }: { tree: ChannelTreeModel; t: Dict; money: (amount: number) => string }) {
  return (
    <ul className="space-y-2 font-hand text-xl">
      <li>
        <bdi className="font-semibold text-green">{tree.source.kindName}</bdi>
        <span className="num ms-2 font-sans text-sm text-ink-2">{money(tree.source.income)}</span>
        <ul className="ms-3 mt-1 space-y-1 border-s border-dashed border-rule ps-4">
          {tree.branches.map((branch) => (
            <li key={branch.channelId ?? "retained"}>
              <BranchLine branch={branch} t={t} money={money} />
            </li>
          ))}
          {tree.source.transfers.map((transfer) => (
            <li key={`source-${transfer.id}`} className="text-ink-2">
              <span aria-hidden className="me-2">↳</span>
              {t.transferOffshoot} <span className="num font-sans text-sm">{money(transfer.amount)}</span>
            </li>
          ))}
        </ul>
      </li>
    </ul>
  );
}

function BranchLine({ branch, t, money }: { branch: ChannelTreeBranch; t: Dict; money: (amount: number) => string }) {
  const retained = branch.channelId === null;
  return (
    <>
      <span aria-hidden className="me-2 text-margin">├─</span>
      <bdi className={retained ? "text-ink-2" : undefined}>{retained ? t.sourceRetained : branch.kindName}</bdi>
      <span className="num ms-2 font-sans text-sm">{money(branch.amount)}</span>
      {!retained && branch.requested !== null && branch.requested > branch.amount && (
        <span className="num ms-1 font-sans text-xs text-ink-2">
          ({t.requestedAmount} {money(branch.requested)})
        </span>
      )}
      {branch.transfers.length > 0 && (
        <ul className="ms-5 space-y-0.5">
          {branch.transfers.map((transfer) => (
            <li key={transfer.id} className="text-ink-2">
              <span aria-hidden className="me-2">↳</span>
              {t.transferOffshoot} <span className="num font-sans text-sm">{money(transfer.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
