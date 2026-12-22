import { githubMain } from './github.js';
import { inspectPublication, type GitHubReader, type Pull } from './publisher.js';
import { inspectPatch } from './guardian.js';

const repository = 'Nitinvaka/nightguard-ai';
const endpoint = 'https://api.github.com/repos/'+repository;
const sha = /^[0-9a-f]{40}$/;

function validBranch(branch:string) {
  if (!/^nightguard\/[a-zA-Z0-9_-]+$/.test(branch)) throw Error('Unexpected branch');
}

function parsePull(p:any,branch:string):Pull {
  if (!Number.isSafeInteger(p?.number) || p.number<1 || typeof p.draft!=='boolean' ||
      !['open','closed'].includes(p.state) || p.head?.ref!==branch ||
      !sha.test(p.head.sha) || typeof p.head.repo?.full_name!=='string' ||
      p.base?.repo?.full_name!==repository || typeof p.base.ref!=='string') throw Error('Unexpected PR');
  return {number:p.number,draft:p.draft,branch,head:p.head.sha,repository:p.head.repo.full_name,
    state:p.merged_at?'merged':p.state,base:p.base.ref};
}

export function githubReader(request:typeof fetch=fetch,token?:string) {
  const get:typeof fetch = (url,options)=>request(url,{...options,method:'GET',redirect:'error',
    signal:AbortSignal.timeout(15000),headers:token?{Authorization:'Bearer '+token}:{}});
  async function read(path:string,optional=false) {
    const response=await get(endpoint+path);
    if (optional && response.status===404) return null;
    if (!response.ok) throw Error('GitHub read failed with HTTP '+response.status);
    const data=await response.json();
    if (!data) throw Error('Empty GitHub response');
    return data;
  }
  const api:GitHubReader={
    repository, main:()=>githubMain(get),
    async ref(branch) {
      validBranch(branch);
      const data=await read('/git/ref/heads/'+branch,true);
      if (data===null) return null;
      if (data.ref!=='refs/heads/'+branch || data.object?.type!=='commit' ||
          !sha.test(data.object.sha)) throw Error('Unexpected branch ref');
      return data.object.sha;
    },
    async pulls(branch) {
      validBranch(branch);
      const found:Pull[]=[];
      for (let page=1;page<=100;page++) {
        const params=new URLSearchParams({state:'all',head:'Nitinvaka:'+branch,per_page:'100',page:String(page)});
        const rows=await read('/pulls?'+params);
        if (!Array.isArray(rows)) throw Error('Expected PR list');
        found.push(...rows.map(p=>parsePull(p,branch)));
        if (rows.length<100) return found;
      }
      throw Error('Incomplete PR history');
    }
  };
  async function metadata() {
    const repo=await read('');
    if (repo.full_name!==repository || repo.default_branch!=='main' || repo.archived!==false ||
        repo.disabled!==false) throw Error('Repository unavailable or changed');
    return {repository,authentication:token?'token':'anonymous',pushPermission:repo.permissions?.push??null};
  }
  return {api,metadata};
}

export type Report = {
  run:string; source:string; attempts:number; local:string; reason:string; outcome:string;
  patch?:{type:string;parent:string;sha:string;branch:string};
  validation?:{type:string;checks?:{compiled:boolean;passed:boolean;names:string[]}};
  scan?:{revision:string};
};

export async function preflight(reader:ReturnType<typeof githubReader>,root:string,report?:Report) {
  const {api}=reader;
  const info={...await reader.metadata(),writesEnabled:false,main:await api.main()};
  const patch=report?.patch;
  if (!patch) return {...info,status:'NO_CANDIDATE'};
  const {branch,parent,sha:head}=patch;
  if (patch.type!=='patched' || !sha.test(parent) || !sha.test(head) ||
      ![1,2].includes(report.attempts) || branch!=='nightguard/local-'+report.run.slice(0,18)+'-'+report.attempts)
    throw Error('Invalid candidate evidence');
  validBranch(branch);
  const remote=await inspectPublication(api,{repository,branch,head,base:'main',draft:true},parent);
  const blockers:string[]=[];
  const checks=report.validation?.checks;
  if (report.source!=='live main') blockers.push('historical or unknown source');
  if (report.local!=='ACCEPT' || report.validation?.type!=='localPassed' ||
      !checks?.compiled || !checks.passed || !checks.names?.length || report.scan?.revision!==parent ||
      report.outcome!=='UNVERIFIED' || report.reason!=='publication disabled') blockers.push('invalid local evidence');
  if (info.main!==parent || typeof remote!=='string') blockers.push('remote state changed or PR exists');
  if (!blockers.length && inspectPatch(parent,head,branch,root).reason) blockers.push('local scope or ref changed');
  if (info.pushPermission!==true) blockers.push('push permission unconfirmed');
  return {...info,branch,parent,head,remote,blockers,status:blockers.length?'BLOCKED':'REVIEW_REQUIRED'};
}
