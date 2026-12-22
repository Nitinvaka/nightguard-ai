import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApi } from './app.js';

const home=process.env.NIGHTGUARD_HOME || fileURLToPath(new URL('../../../../.nightguard/',import.meta.url));
const source=process.env.NIGHTGUARD_DASHBOARD_SOURCE || 'live';
if(source!=='live' && source!=='rehearsal')throw Error('Invalid dashboard source');
const path=process.env.NIGHTGUARD_DASHBOARD_DB || resolve(home,'supervisor.sqlite');
const archive=process.env.NIGHTGUARD_PR3_DB || fileURLToPath(new URL('../../../../outputs/Phase6-PR3-Audit.sqlite',import.meta.url));
const api=buildApi({path,source},source==='live'
  ?{path:archive,source:'rehearsal'}
  :{path:resolve(home,'supervisor.sqlite'),source:'live'});
console.log(await api.listen({host:'127.0.0.1',port:4317}));
