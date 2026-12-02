import { describe, expect, test } from "bun:test";
import { buildRegistry } from "../src/registry.ts";
import { loadConfig } from "../src/config.ts";
import { c0mputeEnabled, C0mputeAnalysisProvider, parseAnalysis, repairForRequest } from "../src/providers/c0mpute.ts";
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

  // Prod 2026-12-02 (WCC): c0mpute output had no asOf and a horizonQuarters
  // that was neither 1 nor 2, so every run failed validation.
  test("repairs what small c0mpute models get wrong, from the request", () => {
    const request = { ticker: "WCC", topic: "WCC", asOf: "2026-12-02T00:00:00.000Z", horizonQuarters: 2, model: "balanced", evidence: [] } as AnalysisRequest;
    const scen = (p: unknown) => ({ probability: p, assumptions: "one", expectedCatalysts: null, invalidationConditions: [] });
    const raw = {
      ticker: "wcc", horizonQuarters: "6 months", thesis: "Distribution margins hold.",
      catalystSummary: ["data centers"], riskSummary: "tariffs",
      catalystScore: "70", managementCredibilityScore: 60, executionScore: 0.55, financialQualityScore: 64,
      valuationScore: 50, marketAttentionScore: 40, dilutionRiskScore: 10, liquidityRiskScore: 5,
      overallScore: 62, confidence: "55%",
      bullCase: scen(30), baseCase: scen("0.5"), bearCase: scen(0.2),
    };
    expect(() => parseAnalysis(raw)).toThrow();
    const a = parseAnalysis(repairForRequest(raw, request));
    expect(a.ticker).toBe("WCC");
    expect(a.asOf).toBe(request.asOf);
    expect(a.horizonQuarters).toBe(2);
    expect(a.companyName).toBe("WCC");
    expect(a.catalystScore).toBe(70);
    expect(a.executionScore).toBe(55);
    expect(a.confidence).toBe(55);
    expect(a.bullCase.probability).toBeCloseTo(0.3);
    expect(a.bullCase.name).toBe("bull");
    expect(a.bullCase.expectedCatalysts).toEqual([]);
    expect(a.evidenceIds).toEqual([]);
  });

  test("never invents a thesis", () => {
    const request = { ticker: "X", topic: "X", asOf: "2026-12-02", horizonQuarters: 1, model: "m", evidence: [] } as AnalysisRequest;
    expect(() => parseAnalysis(repairForRequest({ overallScore: 50 }, request))).toThrow();
  });
});
