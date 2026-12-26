import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import { DomainError } from "@/domain/errors";

export interface ResolvedModel {
  provider: string;
  modelName: string;
  model: LanguageModel;
}

/**
 * Resolves the configured LLM provider & model for Genie and evals.
 * Reads LLM_PROVIDER (google | openai | groq | openrouter) and LLM_MODEL from env vars.
 */
export function resolveLanguageModel(): ResolvedModel {
  const provider = (process.env.LLM_PROVIDER || "").trim().toLowerCase();
  const googleKey =
    process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY || "";
  const openaiKey = process.env.OPENAI_API_KEY || "";
  const groqKey = process.env.GROQ_API_KEY || "";
  const openrouterKey = process.env.OPENROUTER_API_KEY || "";

  const chosenProvider =
    provider ||
    (googleKey
      ? "google"
      : groqKey
        ? "groq"
        : openrouterKey
          ? "openrouter"
          : openaiKey
            ? "openai"
            : "");

  if (chosenProvider === "google") {
    if (!googleKey) {
      throw new DomainError({
        code: "CONFIGURATION_ERROR",
        message: "GOOGLE_GENERATIVE_AI_API_KEY (or GEMINI_API_KEY) is not set.",
        safeNextStep: "Add GEMINI_API_KEY to .env and restart the server.",
      });
    }
    const modelName = process.env.LLM_MODEL || "gemini-3.5-flash-lite";
    const google = createGoogleGenerativeAI({ apiKey: googleKey });
    return { provider: "google", modelName, model: google(modelName) };
  }

  if (chosenProvider === "groq") {
    if (!groqKey) {
      throw new DomainError({
        code: "CONFIGURATION_ERROR",
        message: "GROQ_API_KEY is not set.",
        safeNextStep: "Add GROQ_API_KEY to .env and restart the server.",
      });
    }
    const modelName = process.env.LLM_MODEL || "llama-3.3-70b-versatile";
    const groq = createGroq({ apiKey: groqKey });
    return { provider: "groq", modelName, model: groq(modelName) };
  }

  if (chosenProvider === "openrouter") {
    if (!openrouterKey) {
      throw new DomainError({
        code: "CONFIGURATION_ERROR",
        message: "OPENROUTER_API_KEY is not set.",
        safeNextStep: "Add OPENROUTER_API_KEY to .env and restart the server.",
      });
    }
    const modelName = process.env.LLM_MODEL || "google/gemini-2.5-flash";
    const openrouter = createOpenAI({
      apiKey: openrouterKey,
      baseURL: "https://openrouter.ai/api/v1",
    });
    return { provider: "openrouter", modelName, model: openrouter(modelName) };
  }

  if (chosenProvider === "openai") {
    if (!openaiKey) {
      throw new DomainError({
        code: "CONFIGURATION_ERROR",
        message: "OPENAI_API_KEY is not set.",
        safeNextStep: "Add OPENAI_API_KEY to .env and restart the server.",
      });
    }
    const modelName = process.env.LLM_MODEL || "gpt-4o-mini";
    const openai = createOpenAI({ apiKey: openaiKey });
    return { provider: "openai", modelName, model: openai(modelName) };
  }

  throw new DomainError({
    code: "CONFIGURATION_ERROR",
    message:
      "No LLM API key configured. Set GEMINI_API_KEY (or GOOGLE_GENERATIVE_AI_API_KEY), GROQ_API_KEY, OPENROUTER_API_KEY, or OPENAI_API_KEY.",
    safeNextStep: "Add one provider API key to .env to enable Genie chat and evals.",
  });
}

export function resolveFallbackModel(primaryProvider: string): ResolvedModel | null {
  const candidates: Array<() => ResolvedModel | null> = [
    () => {
      if (primaryProvider === "groq" || !process.env.GROQ_API_KEY) return null;
      const modelName = process.env.GROQ_FALLBACK_MODEL || "llama-3.3-70b-versatile";
      const groq = createGroq({ apiKey: process.env.GROQ_API_KEY });
      return { provider: "groq", modelName, model: groq(modelName) };
    },
    () => {
      if (primaryProvider === "openrouter" || !process.env.OPENROUTER_API_KEY) return null;
      const modelName = process.env.OPENROUTER_FALLBACK_MODEL || "google/gemini-2.5-flash";
      const openrouter = createOpenAI({
        apiKey: process.env.OPENROUTER_API_KEY,
        baseURL: "https://openrouter.ai/api/v1",
      });
      return { provider: "openrouter", modelName, model: openrouter(modelName) };
    },
    () => {
      if (primaryProvider === "openai" || !process.env.OPENAI_API_KEY) return null;
      const modelName = process.env.OPENAI_FALLBACK_MODEL || "gpt-4o-mini";
      const openai = createOpenAI({ apiKey: process.env.OPENAI_API_KEY });
      return { provider: "openai", modelName, model: openai(modelName) };
    },
    () => {
      const googleKey =
        process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY || "";
      if (primaryProvider === "google" || !googleKey) return null;
      const modelName = "gemini-3.5-flash-lite";
      const google = createGoogleGenerativeAI({ apiKey: googleKey });
      return { provider: "google", modelName, model: google(modelName) };
    },
  ];

  for (const fn of candidates) {
    const candidate = fn();
    if (candidate) return candidate;
  }
  return null;
}

export function isTransientProviderError(message: string): boolean {
  return /429|503|rate.?limit|high demand|overloaded|quota|temporarily unavailable/i.test(
    message
  );
}
