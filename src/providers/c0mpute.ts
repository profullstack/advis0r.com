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
          schema: parseAnalysis,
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
