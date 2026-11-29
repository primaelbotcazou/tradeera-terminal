"use client";
import { INSTRUMENTS, CLASS_LABEL } from "@/lib/instruments";

export default function AssetPicker({ value, onChange, ids }: { value: string; onChange: (v: string) => void; ids?: string[] }) {
  const list = ids ? INSTRUMENTS.filter((i) => ids.includes(i.id)) : INSTRUMENTS;
  const groups = [...new Set(list.map((i) => i.cls))];
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="rounded-lg border border-line bg-panel-2 px-2.5 py-1 text-xs font-medium text-fg outline-none focus:border-accent/60"
    >
      {groups.map((g) => (
        <optgroup key={g} label={CLASS_LABEL[g]}>
          {list.filter((i) => i.cls === g).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
        </optgroup>
      ))}
    </select>
  );
}
