export async function register(): Promise<void> {
  // Only boot long-lived streams in the server Node runtime.
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    const mod = await import("./lib/sqd/portal-stream");
    await mod.ensureDefaultStarted();
  } catch (err) {
    console.error("[instrumentation] failed to start SQD stream:", err);
  }
}
