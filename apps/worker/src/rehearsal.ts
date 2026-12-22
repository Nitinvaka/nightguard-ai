import { GithubPull } from '@nightguard/contracts';
import { importer, scout } from './handoff.js';
import { readPullEvidence } from './pull-analysis.js';
import type { Result } from './supervisor.js';

export const rehearsal={
  repo:'Nitinvaka/nightguard-ai',pr:'3',branch:'rehearsal/quantity-import',
  base:'2e23a0702c758d1b1a926375f9a63821ff798a56',
  head:'2393543864694c3c675f50f47528fbd0c798f01b',
  issue:'AaKbw2IqGl5p6JeANr07'
} as const;

export async function currentRehearsal(request:typeof fetch=fetch) {
  const r=await request('https://api.github.com/repos/'+rehearsal.repo+'/pulls/3',{
    method:'GET',redirect:'error',signal:AbortSignal.timeout(15000),cache:'no-store'});
  if (!r.ok) throw Error('Cannot verify PR #3');
  const raw=await r.json();
  const {head,base}=GithubPull.parse(raw);
  if (raw.number!==3 || raw.draft!==true || raw.base.repo?.full_name!==rehearsal.repo ||
      head.repo.full_name!==rehearsal.repo || head.ref!==rehearsal.branch ||
      base.sha!==rehearsal.base || head.sha!==rehearsal.head) throw Error('PR #3 changed');
  return head.sha;
}

export async function scanRehearsal(request:typeof fetch=fetch):Promise<Extract<Result,{type:'scan'}>> {
  const {pr,branch,base,head}=rehearsal;
  await currentRehearsal(request);
  const {analysis,page}=await readPullEvidence(pr,branch,base,head,request);
  const issue=page.issues[0];
  if (analysis.gate!=='ERROR' || page.issues.length!==1 || issue?.key!==rehearsal.issue ||
      issue.rule!=='typescript:S7773' || issue.component!=='Nitinvaka_nightguard-ai:'+importer ||
      issue.line!==4) throw Error('Unexpected PR #3 SonarQube finding');
  const finding=scout({issueKey:issue.key,rule:issue.rule,file:importer,line:issue.line,
    baseline:head,booleanConfirmed:false});
  return {type:'scan',revision:head,findings:1,evidence:{analysisId:'PR-3@'+analysis.date,
    date:analysis.date,gate:analysis.gate,issues:[finding]}};
}
