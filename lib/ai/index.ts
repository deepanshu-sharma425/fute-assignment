import { offlineProvider } from './offline.ts';
import { openAiProvider } from './openai.ts';
import type { Provider } from './types.ts';

/** Chosen by environment only. A failing OpenAI call never falls back silently to the offline rules. */
export function getProvider(): Provider {
  return process.env.AI_PROVIDER === 'offline' ? offlineProvider() : openAiProvider();
}

export function estimateCost(inputTokens: number, outputTokens: number): number {
  const perMillion = (name: string, fallback: number) => Number(process.env[name] || fallback) / 1_000_000;
  return inputTokens * perMillion('OPENAI_INPUT_PRICE', 0.4) + outputTokens * perMillion('OPENAI_OUTPUT_PRICE', 1.6);
}
