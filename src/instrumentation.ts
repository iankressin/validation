// No-op. This app is query-driven: validations run on demand via /api/validate,
// not from a background stream. We keep this file to satisfy the Next.js
// `instrumentationHook` flag without initializing anything.
export async function register(): Promise<void> {
  return;
}
