import { z } from 'zod';

export const FindingSchema = z.strictObject({
  issueKey: z.string().min(1),
  baseline: z.string().regex(/^[0-9a-f]{40}$/),
  rule: z.string().min(1),
  file: z.string().min(1),
  booleanConfirmed: z.boolean()
});

export type Finding = z.infer<typeof FindingSchema>;
export const AnalysisResponse = z.object({
  analyses: z.array(z.object({
    key: z.string().min(1), revision: FindingSchema.shape.baseline, date: z.string().min(1)
  })).length(1)
});
export const IssuePage = z.object({
  paging: z.object({
    pageIndex: z.int().positive(), pageSize: z.int().positive(), total: z.int().nonnegative()
  }),
  issues: z.array(z.object({
    key: z.string().min(1), rule: z.string().min(1), component: z.string().min(1),
    message: z.string(), severity: z.string(), line: z.int().positive().optional()
  }))
});
export const MeasureResponse = z.object({
  component: z.object({
    key: z.string(), measures: z.array(z.object({metric:z.string(), value:z.string().optional()}))
  })
});
export const SummarySchema = z.object({
  approved: z.number().int().nonnegative(),
  deferred: z.number().int().nonnegative()
});
