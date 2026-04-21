"use client";
import { Pill } from "./Pill";

export type CheckStatus = "pass" | "fail" | "na" | "rate-limited" | "error";

export function CheckCell({
  status,
  detail,
  onClick,
}: {
  status: CheckStatus;
  detail?: any;
  onClick?: () => void;
}) {
  const tone =
    status === "pass" ? "ok" : status === "fail" ? "bad" : status === "rate-limited" ? "warn" : "na";
  const label =
    status === "pass"
      ? "✓"
      : status === "fail"
        ? "✗"
        : status === "rate-limited"
          ? "429"
          : status === "error"
            ? "err"
            : "–";
  const title = detail ? JSON.stringify(detail).slice(0, 400) : status;
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-8 text-center cursor-pointer disabled:cursor-default"
      disabled={!onClick}
    >
      <Pill tone={tone as any} title={title}>
        {label}
      </Pill>
    </button>
  );
}
