import { inspectPatch } from './guardian.js';
import { scanRehearsal, rehearsal } from './rehearsal.js';
import type { githubReader } from './preflight.js';
import type { localOnce } from './local.js';

export async function rehearsalPreflight(reader:ReturnType<typeof githubReader>,root:string,
  report:Awaited<ReturnType<typeof localOnce>>,request:typeof fetch=fetch) {
  const {patch,validation,scan}=report;
  if (report.source!=='live PR #3' || report.publish!==false || report.local!=='ACCEPT' ||
      report.outcome!=='UNVERIFIED' || report.reason!=='publication disabled' ||
      validation?.type!=='localPassed' || !validation.checks?.compiled || !validation.checks.passed ||
      !validation.checks.names.length || scan?.type!=='scan' || scan.revision!==rehearsal.head ||
      scan.evidence?.issues[0]?.issueKey!==rehearsal.issue ||
      patch?.type!=='patched' || patch.parent!==rehearsal.head ||
      patch.branch!=='nightguard/local-'+report.run.slice(0,18)+'-'+report.attempts ||
      inspectPatch(patch.parent,patch.sha,patch.branch,root).reason) throw Error('Invalid rehearsal evidence');
  const info=await reader.metadata();
  const main=await reader.api.main();
  const ref=await reader.api.ref(patch.branch);
  const pulls=await reader.api.pulls(patch.branch);
  const latest=await scanRehearsal(request);
  if (info.repository!==rehearsal.repo || main!==rehearsal.base || latest.evidence?.date!==scan.evidence.date ||
      inspectPatch(patch.parent,patch.sha,patch.branch,root).reason) throw Error('Stale PR evidence');
  return {...info,main,pr:3,target:rehearsal.branch,parent:patch.parent,branch:patch.branch,
    candidate:patch.sha,remoteCandidate:ref,existingPRs:pulls.map(p=>p.number),
    status:'BLOCKED',writesEnabled:false,reason:'Rehearsal only. Publisher accepts live main runs only.'};
}
