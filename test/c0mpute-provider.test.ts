import { describe, expect, test } from "bun:test";
import { buildRegistry } from "../src/registry.ts";
import { loadConfig } from "../src/config.ts";
import { c0mputeEnabled, C0mputeAnalysisProvider, mergeNarrative, parseAnalysis, parseNarrative } from "../src/providers/c0mpute.ts";
import { OfflineAnalysisProvider } from "../src/providers/offline.ts";
import type { AnalysisRequest } from "../src/types.ts";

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

  // Prod 2026-12-02 (WCC): asked for the full schema, the 4B peer model sent
  // this shape instead. The narrative reader takes it; scores never come from it.
  const prodAnswer = {
    ticker: "WCC",
    companyName: "WESCO International, Inc.",
    analysis: "WESCO International is positioned in AI infrastructure through data center demand, with a neutral technical trend and an RSI near 53.",
    score: 84,
    evidenceIds: ["news:a", "mkt:WCC:x", "made-up-id"],
  };

  test("reads the narrative from a small model's own key names", () => {
    const n = parseNarrative(prodAnswer);
    expect(n.thesis).toContain("WESCO");
    expect(n.catalysts).toEqual([]);
    expect(n.evidenceIds).toContain("news:a");
    expect(() => parseNarrative({ thesis: "too short" })).toThrow();
    expect(() => parseNarrative("not an object")).toThrow();
    expect(parseNarrative({ thesis: prodAnswer.analysis, risks: "tariffs; leverage", bullCase: { assumptions: ["data centers"] } }).risks).toEqual(["tariffs", "leverage"]);
  });

  test("scores stay deterministic; only the narrative is laid over", async () => {
    const request = { ticker: "WCC", topic: "WCC", asOf: "2026-12-02T00:00:00.000Z", horizonQuarters: 2, model: "m", evidence: [
      { id: "news:a", kind: "news", ticker: "WCC", text: "positive data center demand", hash: "h1", observedAt: "2026-12-01" },
      { id: "mkt:WCC:x", kind: "market", ticker: "WCC", text: "price 200", hash: "h2", observedAt: "2026-12-01" },
    ] } as AnalysisRequest;
    const base = (await new OfflineAnalysisProvider().analyze(request)).analysis;
    const merged = parseAnalysis(mergeNarrative(base, parseNarrative({ ...prodAnswer, catalysts: ["data centers"], bullCase: "Demand holds." }), new Set(request.evidence.map((e) => e.id))));
    expect(merged.overallScore).toBe(base.overallScore);
    expect(merged.confidence).toBe(base.confidence);
    expect(merged.thesis).toBe(prodAnswer.analysis);
    expect(merged.catalystSummary).toEqual(["data centers"]);
    expect(merged.bullCase.assumptions[0]).toBe("Demand holds.");
    expect(merged.evidenceIds).toContain("news:a");
    expect(merged.evidenceIds).not.toContain("made-up-id");
  });
});
