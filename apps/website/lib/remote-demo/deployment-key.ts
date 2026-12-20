/** Next replaces this expression in the server bundle at build time. */
export function demoKey(): string {
  const key = process.env.PRETABLE_DEMO_KEY;
  if (!key) throw new Error("Missing remote demo deployment key");
  return key;
}
