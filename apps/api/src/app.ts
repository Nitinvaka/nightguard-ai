import Fastify from 'fastify';
import { existsSync } from 'node:fs';
import { demoPath, readSummary, readDashboard, type DashboardConfig } from '@nightguard/storage';

const routes={
  overview:'/overview',runs:'/runs',run:'/runs/:id',events:'/runs/:id/events',
  findings:'/runs/:id/findings',report:'/runs/:id/report',task:'/tasks/:id'
} as const;

function page(query:Record<string,unknown>,paged:boolean){
  if(Object.keys(query).some(k=>!paged || !['after','limit'].includes(k)))return null;
  const {after='0',limit='50'}=query;
  if(typeof after!=='string'||typeof limit!=='string'||! /^(0|[1-9]\d*)$/.test(after)
      || !/^[1-9]\d?$|^100$/.test(limit)||!Number.isSafeInteger(Number(after)))return null;
  return {after:Number(after),limit:Number(limit)};
}

export function buildApi(config:DashboardConfig,alternate?:Required<DashboardConfig>){
  const api=Fastify({routerOptions:{maxParamLength:512}});
  api.setNotFoundHandler((_,reply)=>reply.code(404).send({error:'not_found'}));
  api.get('/health',async()=>({ok:true}));
  api.get('/api/demo',async()=>{
    const file=demoPath();
    return {mode:'fixture',summary:existsSync(file)?readSummary(file):null};
  });
  registerViews('/api/v1',config);
  registerViews('/api/v1/'+(config.source??'live'),config);
  if(alternate)registerViews('/api/v1/'+alternate.source,alternate);
  return api;

  function registerViews(prefix:string,source:DashboardConfig){
    for(const view of Object.keys(routes) as (keyof typeof routes)[]){
      const paged=['runs','events','findings','report'].includes(view);
      api.get<{Params:{id?:string};Querystring:Record<string,unknown>}>(prefix+routes[view],async(req,reply)=>{
        reply.header('Cache-Control','no-store');
        const {id}=req.params;
        const cursor=page(req.query,paged);
        const valid=view==='task'?/^[a-f0-9]{64}$/:/^[\w.-]{1,128}$/;
        if(!cursor || (id!==undefined && (!valid.test(id)||id==='.'||id==='..')))
          return reply.code(400).send({error:'invalid_request'});
        try{
          const result=readDashboard(source,view,id?{id,...cursor}:cursor);
          return result??reply.code(404).send({error:'not_found'});
        }catch{
          return reply.code(503).send({error:'dashboard_unavailable'});
        }
      });
    }
  }
}
