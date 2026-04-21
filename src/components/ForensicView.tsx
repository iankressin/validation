"use client";

import clsx from "clsx";

export function RootDiffStrip({
  computed,
  expected,
  label,
}: {
  computed?: string;
  expected?: string;
  label: string;
}) {
  if (!computed || !expected) return null;
  const a = (computed.startsWith("0x") ? computed.slice(2) : computed).toLowerCase();
  const b = (expected.startsWith("0x") ? expected.slice(2) : expected).toLowerCase();
  return (
    <div className="panel-2 rounded p-3 border border-[var(--border)]">
      <div className="muted text-xs uppercase tracking-wider mb-1">{label}</div>
      <div className="hex flex flex-col gap-1">
        <div>
          <span className="muted mr-2">computed</span>
          <span>
            {a.split("").map((c, i) => (
              <span
                key={i}
                className={clsx(
                  a[i] === b[i] ? "text-white/80" : "text-[var(--bad)] font-semibold",
                )}
              >
                {c}
              </span>
            ))}
          </span>
        </div>
        <div>
          <span className="muted mr-2">expected</span>
          <span>
            {b.split("").map((c, i) => (
              <span
                key={i}
                className={clsx(
                  a[i] === b[i] ? "text-white/80" : "text-[var(--ok)] font-semibold",
                )}
              >
                {c}
              </span>
            ))}
          </span>
        </div>
      </div>
    </div>
  );
}

export function BloomHeatmap({
  computed,
  expected,
}: {
  computed?: string;
  expected?: string;
}) {
  if (!computed || !expected) return null;
  const a = parseBits(computed);
  const b = parseBits(expected);
  if (!a || !b) return null;
  const cells: Array<{ i: number; c: boolean; e: boolean }> = [];
  for (let i = 0; i < 2048; i++) cells.push({ i, c: a[i] === 1, e: b[i] === 1 });
  return (
    <div className="panel-2 rounded p-3 border border-[var(--border)]">
      <div className="muted text-xs uppercase tracking-wider mb-2">
        Logs bloom bit diff (2048 bits)
      </div>
      <div
        className="grid gap-[1px]"
        style={{ gridTemplateColumns: "repeat(64, 6px)" }}
      >
        {cells.map((cell) => {
          const tone = cellTone(cell.c, cell.e);
          return (
            <div
              key={cell.i}
              title={`bit ${cell.i}: computed=${cell.c ? "1" : "0"}, expected=${cell.e ? "1" : "0"}`}
              className={clsx(
                "w-[6px] h-[6px] rounded-[1px]",
                tone === "both" && "bg-[var(--ok)]/70",
                tone === "none" && "bg-white/5",
                tone === "missing" && "bg-[var(--bad)]",
                tone === "extra" && "bg-[var(--warn)]",
              )}
            />
          );
        })}
      </div>
      <div className="mt-2 flex gap-3 text-[11px] muted">
        <span>
          <span className="inline-block w-2 h-2 mr-1 align-[2px] bg-[var(--ok)]/70" /> agreed set
        </span>
        <span>
          <span className="inline-block w-2 h-2 mr-1 align-[2px] bg-[var(--bad)]" /> expected set, RPC
          missing
        </span>
        <span>
          <span className="inline-block w-2 h-2 mr-1 align-[2px] bg-[var(--warn)]" /> RPC set, expected
          not
        </span>
      </div>
    </div>
  );
}

function cellTone(c: boolean, e: boolean): "both" | "missing" | "extra" | "none" {
  if (c && e) return "both";
  if (!c && e) return "missing";
  if (c && !e) return "extra";
  return "none";
}

function parseBits(hex: string): number[] | null {
  const h = hex.startsWith("0x") ? hex.slice(2) : hex;
  if (h.length !== 512) return null;
  const bytes = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    bytes[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  }
  const bits: number[] = new Array(2048);
  for (let b = 0; b < 2048; b++) {
    const byteIndex = 256 - 1 - (b >> 3);
    const mask = 1 << (b & 7);
    bits[b] = (bytes[byteIndex] & mask) !== 0 ? 1 : 0;
  }
  return bits;
}

export function LogIndexTimeline({
  count,
  max,
  gaps,
  duplicates,
}: {
  count?: number;
  max?: number;
  gaps?: number[];
  duplicates?: number[];
}) {
  if (count == null || max == null) return null;
  const total = Math.max(count, max + 1);
  if (total === 0) {
    return <div className="muted text-xs">no logs in this block</div>;
  }
  const gapSet = new Set(gaps ?? []);
  const dupSet = new Set(duplicates ?? []);
  return (
    <div className="panel-2 rounded p-3 border border-[var(--border)]">
      <div className="muted text-xs uppercase tracking-wider mb-2">
        Log-index continuity (0..{total - 1})
      </div>
      <div
        className="grid gap-[2px]"
        style={{ gridTemplateColumns: `repeat(${Math.min(64, total)}, 10px)` }}
      >
        {Array.from({ length: total }).map((_, i) => {
          const isGap = gapSet.has(i);
          const isDup = dupSet.has(i);
          return (
            <div
              key={i}
              title={`index ${i}${isGap ? " (missing)" : ""}${isDup ? " (duplicate)" : ""}`}
              className={clsx(
                "h-2.5 rounded-[1px]",
                isGap ? "bg-[var(--bad)]" : isDup ? "bg-[var(--warn)]" : "bg-[var(--ok)]/60",
              )}
            />
          );
        })}
      </div>
    </div>
  );
}

export function ExplainBanner({
  text,
}: {
  text: string;
}) {
  return (
    <div className="panel-2 rounded p-3 border border-[var(--border)] text-sm muted leading-relaxed">
      {text}
    </div>
  );
}
