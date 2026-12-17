import { z } from 'zod';

export const FindingSchema = z.strictObject({
  issueKey: z.string().min(1),
  baseline: z.string().regex(/^[0-9a-f]{40}$/),
  rule: z.string().min(1),
  file: z.string().min(1),
  booleanConfirmed: z.boolean()
});

export type Finding = z.infer<typeof FindingSchema>;
export const SummarySchema = z.object({
  approved: z.number().int().nonnegative(),
  deferred: z.number().int().nonnegative()
});
