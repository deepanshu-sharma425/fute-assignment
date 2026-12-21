import { hostedProvider } from './hosted.ts';
import { offlineProvider } from './offline.ts';
import type { Provider } from './types.ts';

/** Chosen by environment only. A failing AI call never falls back silently to another provider. */
export function getProvider(): Provider {
  const name = process.env.AI_PROVIDER;
  if (name === 'offline') return offlineProvider();
  return hostedProvider(name === 'groq' ? 'groq' : 'openai');
}

export function estimateCost(inputTokens: number, outputTokens: number): number {
  const perMillion = (name: string, fallback: number) => Number(process.env[name] || fallback) / 1_000_000;
  return inputTokens * perMillion('AI_INPUT_PRICE', 0.4) + outputTokens * perMillion('AI_OUTPUT_PRICE', 1.6);
}
