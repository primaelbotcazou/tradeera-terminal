"use client";
import clsx from "clsx";
import { INSTRUMENTS, CLASS_LABEL } from "@/lib/instruments";

export default function AssetPicker({ value, onChange, ids, large }: { value: string; onChange: (v: string) => void; ids?: string[]; large?: boolean }) {
  const list = ids ? INSTRUMENTS.filter((i) => ids.includes(i.id)) : INSTRUMENTS;
  const groups = [...new Set(list.map((i) => i.cls))];
  return (
    <span className={clsx("relative inline-flex items-center", large ? "-ml-1" : "")}>
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Choisir un actif"
        className={clsx("cursor-pointer appearance-none rounded-md pl-1 pr-6 text-fg hover:bg-panel-2", large ? "field-sizing-content py-0.5 text-[24px] font-semibold leading-tight" : "bg-panel-2 py-1.5 pl-3 text-[14px]")}>
        {groups.map((g) => (
          <optgroup key={g} label={CLASS_LABEL[g]} className="bg-panel-2 text-[14px] font-normal text-mute">
            {list.filter((i) => i.cls === g).map((i) => <option key={i.id} value={i.id} className="text-fg">{i.name}</option>)}
          </optgroup>
        ))}
      </select>
      <svg viewBox="0 0 12 12" width="12" height="12" className="pointer-events-none absolute right-1.5 text-mute" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="m2.5 4.5 3.5 3.5 3.5-3.5" /></svg>
    </span>
  );
}
