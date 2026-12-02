/**
 * c0mpute analysis provider: the default, ahead of Anthropic and OpenAI.
 *
 * The paid vendors are out of credit and are not being topped up, so the
 * analysis goes to the c0mpute peer network first through the house package
 * @profullstack/ai-providers. The app's own provider loop (server.ts,
 * consensus) still falls through to Anthropic and OpenAI when this throws.
 *
 * c0mpute has no tool calling, so the StockAnalysis is asked for as JSON
 * against the same schema the vendors get as a tool, then put through the
 * same shape repair and Zod validation. One repair round is spent on the same
 * provider before failing.
 *
 * Env: C0MPUTE_API_KEY (account key), C0MPUTE_TIMEOUT_MS, C0MPUTE_MODELS,
 * C0MPUTE_DISABLED=1 to skip it.
 */
import { generateObjectOn, getAi } from "@profullstack/ai-providers";
import type {
  AnalysisRequest,
  AnalysisResult,
  CostEstimate,
  ModelDescriptor,
  StockAnalysis,
} from "../types.ts";
import type { AnalysisProvider } from "./interfaces.ts";
import {
  SYSTEM_PROMPT,
  buildUserPrompt,
  inputHash,
  promptHash,
} from "../analysis/prompt.ts";
import {
  StockAnalysisSchema,
  coerceAnalysisShape,
  stockAnalysisJsonSchema,
} from "../analysis/schema.ts";
import { estimateTokens } from "../analysis/cost.ts";

export function c0mputeEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return !/^(1|true|on|yes)$/i.test(env.C0MPUTE_DISABLED ?? "");
}

/** Shape repair first, then the same Zod schema the vendor paths use. */
export function parseAnalysis(value: unknown): StockAnalysis {
  return StockAnalysisSchema.parse(coerceAnalysisShape(value)) as StockAnalysis;
}

const SCORE_FIELDS = [
  "catalystScore", "managementCredibilityScore", "executionScore", "financialQualityScore",
  "valuationScore", "marketAttentionScore", "dilutionRiskScore", "liquidityRiskScore",
  "overallScore", "confidence",
] as const;

function num(v: unknown): unknown {
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v.replace(/%$/, "")))) {
    return Number(v.replace(/%$/, ""));
  }
  return v;
}

function strList(v: unknown): unknown {
  if (v == null) return [];
  if (typeof v === "string") return v.trim() ? [v.trim()] : [];
  return v;
}

/**
 * Repair the shapes small peer-network models get wrong, before validation.
 *
 * Measured on prod 2026-12-02 (WCC): the c0mpute models left out `asOf` and
 * sent a `horizonQuarters` that was neither 1 nor 2, so every c0mpute run was
 * thrown away and the request fell through to the paid vendors. The request
 * already knows ticker, as-of date and horizon; those are facts, not model
 * output, so they are taken from the request. Numbers sent as strings or as
 * percentages are normalized and missing scenario lists become empty. Thesis
 * and scores are never invented: if those are missing the parse still fails.
 */
export function repairForRequest(value: unknown, request: AnalysisRequest): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const out = { ...(value as Record<string, unknown>) };
  out.ticker = request.ticker;
  out.asOf = request.asOf;
  out.horizonQuarters = request.horizonQuarters;
  if (typeof out.companyName !== "string" || !out.companyName.trim()) {
    out.companyName = request.facts?.companyName ?? request.ticker;
  }
  for (const f of SCORE_FIELDS) {
    const n = num(out[f]);
    // A 0-1 fraction where 0-100 is asked for is the common slip.
    out[f] = typeof n === "number" ? Math.min(100, Math.max(0, n > 0 && n < 1 ? Math.round(n * 1000) / 10 : n)) : n;
  }
  for (const f of ["catalystSummary", "riskSummary", "evidenceIds", "missingData"]) {
    if (out[f] == null) out[f] = [];
  }
  for (const [key, name] of [["bullCase", "bull"], ["baseCase", "base"], ["bearCase", "bear"]] as const) {
    const sc = out[key];
    if (!sc || typeof sc !== "object" || Array.isArray(sc)) continue;
    const c = { ...(sc as Record<string, unknown>) };
    c.name = name;
    let pr = num(c.probability);
    if (typeof pr === "number" && pr > 1 && pr <= 100) pr = pr / 100;
    c.probability = pr;
    for (const f of ["assumptions", "expectedCatalysts", "invalidationConditions"]) c[f] = strList(c[f]);
    const r = c.estimatedRange as Record<string, unknown> | undefined;
    if (r && (typeof num(r.low) !== "number" || typeof num(r.high) !== "number")) delete c.estimatedRange;
    else if (r) c.estimatedRange = { low: num(r.low), high: num(r.high), methodology: String(r.methodology ?? "") };
    out[key] = c;
  }
  return out;
}

export class C0mputeAnalysisProvider implements AnalysisProvider {
  readonly id = "c0mpute";

  async listModels(): Promise<ModelDescriptor[]> {
    // The peer network picks from C0MPUTE_MODELS in order; aliases such as
    // `balanced` or `latest` mean nothing here and are ignored.
    return [{ id: "c0mpute", provider: this.id, displayName: "c0mpute peer network" }];
  }

  async analyze(request: AnalysisRequest): Promise<AnalysisResult> {
    if (!c0mputeEnabled()) throw new Error("c0mpute disabled (C0MPUTE_DISABLED)");
    const user = buildUserPrompt(request);
    const { value } = await getAi().run(
      (p) =>
        generateObjectOn(p, {
          system: SYSTEM_PROMPT,
          user,
          name: "StockAnalysis",
          jsonSchema: stockAnalysisJsonSchema as Record<string, unknown>,
          schema: (v: unknown) => parseAnalysis(repairForRequest(v, request)),
          maxTokens: 8000,
          temperature: 0,
          feature: "advis0r.analyze",
        }),
      { feature: "advis0r.analyze", only: ["c0mpute"] },
    );
    return {
      provider: this.id,
      model: value.model,
      promptHash: promptHash(SYSTEM_PROMPT, user),
      inputHash: inputHash(request),
      analysis: value.object,
    };
  }

  async estimateCost(request: AnalysisRequest): Promise<CostEstimate> {
    const user = buildUserPrompt(request);
    const inputTokens = estimateTokens(SYSTEM_PROMPT + user);
    const outputTokens = 2000;
    // About 5 micro-USD per short JSON job, paid from node earnings.
    return { provider: this.id, model: "c0mpute", inputTokens, outputTokens, estimatedUsd: 0.00001 };
  }
}
