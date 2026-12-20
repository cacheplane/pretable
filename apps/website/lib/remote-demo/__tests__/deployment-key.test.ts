import { afterEach, expect, it, vi } from "vitest";
import { demoKey } from "../deployment-key";
import config from "../../../next.config";

afterEach(() => {
  vi.unstubAllEnvs();
});

it("binds the same private fixture key to every server handler in a build", () => {
  const key = config.compiler?.defineServer?.["process.env.PRETABLE_DEMO_KEY"];
  expect(typeof key).toBe("string");
  expect(String(key)).toMatch(/^[a-f0-9]{64}$/);
  expect(
    JSON.stringify({
      ...config,
      compiler: { ...config.compiler, defineServer: undefined },
    }).includes(String(key)),
  ).toBe(false);
  vi.stubEnv("PRETABLE_DEMO_KEY", String(key));
  expect(demoKey() === key).toBe(true);
});

it("fails closed without a deployment key", () => {
  vi.stubEnv("PRETABLE_DEMO_KEY", undefined);
  expect(() => demoKey()).toThrow(/deployment key/i);
});
