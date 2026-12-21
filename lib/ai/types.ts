import { z } from 'zod';

export const certainties = ['stated', 'inferred', 'uncertain'] as const;
export type Certainty = (typeof certainties)[number];

/** The shape the AI must return. Department names come from the organisation's own configuration. */
export const summarySchema = (departments: string[]) =>
  z.object({
    changes: z.array(
      z.object({
        field: z.string().describe('The label used in the brief, e.g. "Entrance facade"'),
        old_value: z.string().nullable().describe('Value in the OLD version, or null if absent'),
        new_value: z.string().nullable().describe('Value in the NEW version, or null if removed'),
        old_evidence: z.string().nullable().describe('Exact quote from the OLD version that contains old_value, or null'),
        new_evidence: z.string().nullable().describe('Exact quote from the NEW version that contains new_value, or null'),
        impacts: z.array(
          z.object({
            department: z.enum(departments as [string, ...string[]]),
            impact: z.string().describe('One sentence on what this means for the department'),
            certainty: z
              .enum(certainties)
              .describe('stated: the brief says it. inferred: a reasonable conclusion. uncertain: a guess that needs checking.'),
            suggested_action: z.string().describe('One short imperative sentence'),
          }),
        ),
      }),
    ),
  });

export type Summary = z.infer<ReturnType<typeof summarySchema>>;

export interface CompareInput {
  before: string;
  after: string;
  departments: string[];
}

export interface CompareResult {
  summary: unknown; // always re-validated by the caller, whichever provider produced it
  inputTokens: number;
  outputTokens: number;
}

export type ProviderName = 'openai' | 'groq' | 'offline';

export interface Provider {
  name: ProviderName;
  model: string;
  compare(input: CompareInput): Promise<CompareResult>;
}

export type AiErrorCode = 'timeout' | 'not_configured' | 'rate_limited' | 'unavailable' | 'bad_output';

export class AiError extends Error {
  code: AiErrorCode;
  constructor(code: AiErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}
