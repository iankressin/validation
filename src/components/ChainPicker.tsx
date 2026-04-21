"use client";
import { useTransition } from "react";

export function ChainPicker({
  chains,
  current,
  onChange,
}: {
  chains: { id: string; label: string; providerCount: number }[];
  current: string;
  onChange: (id: string) => void;
}) {
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex items-center gap-2">
      <label className="muted text-xs uppercase tracking-wide">Chain</label>
      <select
        disabled={pending}
        value={current}
        onChange={(e) => {
          const id = e.target.value;
          startTransition(() => onChange(id));
        }}
        className="panel bg-transparent text-sm px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-400"
      >
        {chains.map((c) => (
          <option key={c.id} value={c.id} className="bg-[#111418]">
            {c.label} ({c.providerCount} RPCs)
          </option>
        ))}
      </select>
    </div>
  );
}
