import { z } from 'zod';

const sha=z.string().regex(/^[a-f0-9]{40}$/);
const number=z.int().nonnegative();
const key=z.string().regex(/^[\w.-]{1,128}$/);
const taskId=z.string().regex(/^[a-f0-9]{64}$/);
const time=z.iso.datetime();
const step=z.enum(['PREFLIGHT','RECOVER','SCAN','SELECT','IDLE','BASELINE','PATCH','LOCAL_CHECK',
  'RETRY','PUBLISH','CLOUD_CHECK','WAIT','READY_FOR_REVIEW','VERIFY_MAIN','DEFERRED','REJECTED',
  'SUPERSEDED','PAUSED','UNVERIFIED','CLOSED_UNMERGED','RESOLVED','BLOCKED','FINISHED']);
const actor=z.enum(['Supervisor','Scout','Strategist','Tirion','Guardian','Publisher','Observer']);
const gate=z.enum(['OK','ERROR','NONE','WARN']).nullable();
const common={
  source:z.enum(['live','rehearsal']),repository:z.literal('Nitinvaka/nightguard-ai'),
  branch:z.enum(['main','rehearsal/quantity-import']),snapshotAt:time
};
const metrics=z.object({
  ncloc:number.nullable(),bugs:number.nullable(),code_smells:number.nullable(),
  vulnerabilities:number.nullable(),security_hotspots:number.nullable(),
  coverage:z.number().min(0).max(100).nullable(),duplicated_lines_density:z.number().min(0).max(100).nullable()
});
const scan=z.object({runId:key,revision:sha,analyzedAt:time,gate,unresolved:number,metrics});
const assignment=z.object({actor,step,status:z.enum(['pending','sent'])});
const run=z.object({
  id:key,step,active:z.boolean(),version:number,lastSeq:number,startedAt:time,lastEventAt:time,
  deadline:time,drainAt:time,attempt:number.max(2),calls:number,modelLimit:number,
  taskId:taskId.nullable(),candidate:sha.nullable(),baseline:sha.nullable(),
  resume:step.nullable(),wakeAt:time.nullable(),assignment:assignment.nullable(),
  heartbeatAt:time.nullable()
});
const summary=z.object({
  id:taskId,runId:key,step,issue:key,baseline:sha,candidate:sha.nullable(),attempt:number.max(2),
  pr:z.int().positive().nullable(),resume:step.nullable(),wakeAt:time.nullable()
});
const event=z.object({
  seq:number,recordedAt:time,kind:key,prior:step.nullable(),state:step,actor:actor.nullable(),
  step:step.nullable(),taskId:taskId.nullable()
});
const checks=z.object({compiled:z.boolean(),passed:z.boolean(),testCount:number});
const attempt=z.object({number:number.min(1).max(2),runId:key,candidate:sha.nullable(),
  outcome:z.union([step,z.literal('reserved')]),checks:checks.nullable()});
const finding=z.object({
  issue:key,rule:z.string().regex(/^[\w.:-]{1,150}$/),file:z.string().max(500).nullable(),
  line:z.int().positive().nullable(),decision:z.enum(['approve','defer']).nullable()
});
const cursor={nextCursor:number,hasMore:z.boolean()};
export const dashboardSchemas={
  overview:z.object({...common,activeRunId:key.nullable(),latestRunId:key.nullable(),
    scan:scan.nullable(),pendingReviews:number,pausedTasks:number}),
  runs:z.object({...common,runs:z.array(run),...cursor}),
  run:z.object({...common,run,scan:scan.nullable()}),
  events:z.object({...common,runId:key,events:z.array(event),...cursor}),
  findings:z.object({...common,runId:key,scan:scan.nullable(),findings:z.array(finding),...cursor}),
  task:z.object({...common,task:summary,attempts:z.array(attempt),baselineChecks:checks.nullable(),
    audit:z.array(z.object({kind:key,recordedAt:time})),
    cloud:z.object({revision:sha,gate,open:number.nullable(),newIssues:number.nullable(),originalFixed:z.boolean()}).nullable(),
    diff:z.null()}),
  report:z.object({...common,run,tasks:z.array(summary),...cursor,
    timing:z.object({elapsedMs:number.nullable(),activeMs:number.nullable(),waitingMs:number.nullable(),
      blockedMs:number.nullable(),offlineMs:number.nullable(),unknownMs:number.nullable()})})
};
export type DashboardView=keyof typeof dashboardSchemas;
export type DashboardResponse<K extends DashboardView>=z.infer<(typeof dashboardSchemas)[K]>;
