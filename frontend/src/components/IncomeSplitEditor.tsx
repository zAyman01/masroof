"use client";

import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import type { Dict } from "@/lib/i18n";

function idPart(value: string): string {
  return value.replace(/\s+/g, "-");
}

export type IncomeSplitMode = "percentage" | "flat_amount";
export type IncomeSplitChannel = { key: string; kindName: string };
export type IncomeSplitDestination = { key: string; value: string };

export function IncomeSplitEditor({
  t,
  channels,
  sourceKey,
  mode,
  destinations,
  error,
  onSourceChange,
  onModeChange,
  onDestinationChange,
  onSave,
  onReview,
  showActions = true,
}: {
  t: Dict;
  channels: IncomeSplitChannel[];
  sourceKey: string;
  mode: IncomeSplitMode;
  destinations: IncomeSplitDestination[];
  error?: string | null;
  onSourceChange: (key: string) => void;
  onModeChange: (mode: IncomeSplitMode) => void;
  onDestinationChange: (key: string, value: string) => void;
  onSave?: () => void;
  onReview?: () => void;
  showActions?: boolean;
}) {
  const ids = useId();
  const destinationOptions = channels.filter((channel) => channel.key !== sourceKey);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={`${ids}-source`}>{t.incomeReceivingChannel}</Label>
          <NativeSelect id={`${ids}-source`} value={sourceKey} onChange={(e) => onSourceChange(e.target.value)}>
            {channels.map((channel) => <option key={channel.key} value={channel.key}>{channel.kindName}</option>)}
          </NativeSelect>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${ids}-mode`}>{t.recurringSplitMode}</Label>
          <NativeSelect id={`${ids}-mode`} value={mode} onChange={(e) => onModeChange(e.target.value as IncomeSplitMode)}>
            <option value="percentage">{t.percentageMode}</option>
            <option value="flat_amount">{t.flatAmountMode}</option>
          </NativeSelect>
        </div>
      </div>

      <div className="mt-4 space-y-2">
        {destinationOptions.map((channel) => {
          const row = destinations.find((destination) => destination.key === channel.key);
          const fieldId = `${ids}-destination-${idPart(channel.key)}`;
          return (
            <div key={channel.key} className="grid grid-cols-[1fr_8rem] items-end gap-2">
              <Label htmlFor={fieldId}>{channel.kindName}</Label>
              <Input
                id={fieldId}
                className="num h-11"
                inputMode="decimal"
                placeholder={mode === "percentage" ? "25" : t.placeholderAmount}
                value={row?.value ?? ""}
                onChange={(e) => onDestinationChange(channel.key, e.target.value)}
              />
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-ink-2">{mode === "percentage" ? t.percentageHint : t.flatAmountHint}</p>

      {showActions && (
        <div className="mt-3 flex flex-wrap gap-2">
          {onSave && <Button type="button" variant="outline" className="h-11" onClick={onSave}>{t.saveRecurring}</Button>}
          {onReview && <Button type="button" variant="outline" className="h-11" disabled={!sourceKey} onClick={onReview}>{t.reviewThisCycle}</Button>}
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
    </div>
  );
}
