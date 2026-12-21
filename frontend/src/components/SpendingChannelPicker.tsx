"use client";

import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { channelKindName } from "@/lib/channel-kind";
import { useLang } from "@/lib/use-dict";

export type SpendingChannelOption = { id: number; kindName: string; archived?: boolean };

export function SpendingChannelPicker({
  id,
  label,
  unassignedLabel,
  value,
  channels,
  disabled = false,
  onChange,
}: {
  id: string;
  label: string;
  unassignedLabel?: string;
  value: number | null;
  channels: SpendingChannelOption[];
  disabled?: boolean;
  onChange: (spendingChannelId: number | null) => void;
}) {
  const active = channels.filter((channel) => !channel.archived || channel.id === value);
  const lang = useLang();
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <NativeSelect id={id} value={value === null ? "" : String(value)} disabled={disabled} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}>
        {unassignedLabel && <option value="">{unassignedLabel}</option>}
        {active.map((channel) => (
          <option key={channel.id} value={channel.id}>
            {channelKindName(channel.kindName, lang)}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}
