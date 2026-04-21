import clsx from "clsx";

export function Pill({
  tone,
  children,
  title,
}: {
  tone: "ok" | "bad" | "warn" | "na" | "neutral";
  children: React.ReactNode;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={clsx(
        "pill",
        tone === "ok" && "pill-ok",
        tone === "bad" && "pill-bad",
        tone === "warn" && "pill-warn",
        tone === "na" && "pill-na",
      )}
    >
      {children}
    </span>
  );
}
