import { z } from 'zod';

export const FindingSchema = z.strictObject({
  issueKey: z.string().min(1),
  baseline: z.string().regex(/^[0-9a-f]{40}$/),
  rule: z.string().min(1),
  file: z.string().min(1),
  line: z.int().positive().optional(),
  booleanConfirmed: z.boolean()
});

export type Finding = z.infer<typeof FindingSchema>;
export const ImportEvidenceSchema = z.strictObject({
  revision: FindingSchema.shape.baseline,
  blob: z.string().regex(/^[0-9a-f]{40}$/),
  clean: z.boolean()
});
export type ImportEvidence = z.infer<typeof ImportEvidenceSchema>;
export const TriageInput = z.strictObject({
  finding: FindingSchema,
  evidence: ImportEvidenceSchema.nullable()
});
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
export const PullAnalysisList = z.object({
  pullRequests: z.array(z.object({
    key:z.string(), branch:z.string(), base:z.string(), url:z.string().optional(),
    analysisDate:z.string().optional(),
    commit:z.object({sha:z.string()}).optional(),
    status:z.object({qualityGateStatus:z.string()}).optional()
  }))
});
export const GithubPull = z.object({
  state:z.literal('open'),
  head:z.object({ref:z.string(),sha:z.string(),repo:z.object({full_name:z.string()})}),
  base:z.object({ref:z.literal('main'),sha:z.string()})
});
export { dashboardSchemas, type DashboardView, type DashboardResponse } from './dashboard.js';
