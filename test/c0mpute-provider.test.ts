import { describe, expect, test } from "bun:test";
import { buildRegistry } from "../src/registry.ts";
import { loadConfig } from "../src/config.ts";
import { c0mputeEnabled, C0mputeAnalysisProvider } from "../src/providers/c0mpute.ts";

describe("c0mpute analysis provider", () => {
  test("c0mpute is the default and leads the provider order", () => {
    const config = loadConfig();
    expect(config.ai.defaultProvider).toBe("c0mpute");
    const registry = buildRegistry(config);
    const order = [...registry.ai.keys()].filter((k) => k !== "offline");
    expect(order[0]).toBe("c0mpute");
    expect(order).toContain("anthropic");
    expect(order).toContain("openai");
  });

  test("C0MPUTE_DISABLED is the only off switch", () => {
    expect(c0mputeEnabled({})).toBe(true);
    expect(c0mputeEnabled({ C0MPUTE_DISABLED: "1" })).toBe(false);
  });

  test("lists a model without any vendor key", async () => {
    const models = await new C0mputeAnalysisProvider().listModels();
    expect(models[0]?.provider).toBe("c0mpute");
  });
});
