import { createOmega, defineWorkflow, toolStep } from '@future-agi/omega-core/framework';
import { openSupervisor } from './checkpoints.js';
import { assignment, receive, type Result, type Snapshot, type Ticket } from './supervisor.js';

type Store = ReturnType<typeof openSupervisor>;
type Adapter = (ticket:Ticket) => Promise<Result>;
export type Adapters = Readonly<Record<Ticket['actor'],Adapter>>;
export type EngineOptions = {
  store:Store; run:string; now:()=>number; adapters:Adapters;
  lookup:(ticket:Ticket)=>Promise<Result|undefined>;
};

const omega = createOmega();

// Omega plans one assignment per durable transition. Replays never invoke adapters.
const plan = defineWorkflow({
  name:'NightGuard supervisor dispatch',
  steps:[
    toolStep('route',{
      name:'select_assignment',description:'Route the current checkpoint to the responsible agent',
      inputSchema:{type:'object'},
      execute: async input=>{
        if (typeof input.snapshot !== 'string' || typeof input.time !== 'number') throw Error('Invalid checkpoint');
        const state:Snapshot = JSON.parse(input.snapshot);
        const job = assignment(state,input.time);
        if (!job) throw Error('No dispatchable assignment');
        return {id:job.id,actor:job.actor,step:job.step};
      }
    })
  ]
});

export function supervisorEngine({store,run,now,adapters,lookup}:EngineOptions) {
  async function dispatch(state:Snapshot,time:number) {
    const result = await omega.runWorkflow(plan,{snapshot:JSON.stringify(state),time});
    const route = result.output;
    const expected = assignment(state,time);
    if (result.status !== 'succeeded' || !expected || !route || typeof route !== 'object' ||
        !('id' in route) || route.id !== expected.id || !('actor' in route) ||
        route.actor !== expected.actor || !('step' in route) || route.step !== expected.step) {
      throw Error('Omega returned a mismatched assignment');
    }
    const ticket = store.claim(run,now(),expected.id);
    if (!ticket) return store.load(run);
    const response = await adapters[ticket.actor](ticket);
    const at = now();
    // A bad response must not leave a dispatched task spinning on the same step.
    const valid = receive(state,ticket,response,at) !== state;
    return store.complete(run,ticket,valid ? response : {type:'ambiguous'},at);
  }

  return {
    // Explicit startup operation. The host must establish that the old worker exited first.
    async restore() {
      const state = store.advance(run,now());
      const job = store.active(run);
      if (job?.status !== 'sent') return state;
      const receipt = await lookup(job.ticket);
      if (receipt && receive(state,job.ticket,receipt,now()) === state)
        return store.reconcile(run,job.ticket,now(),{type:'ambiguous'});
      return store.reconcile(run,job.ticket,now(),receipt);
    },
    async drive(limit=64) {
      for (let i=0;i<limit;i++) {
        const time = now();
        const state = store.advance(run,time);
        const job = store.active(run);
        if (!job || job.status !== 'pending') return state;
        const next = await dispatch(state,time);
        if (next.version === state.version) return next;
      }
      throw Error('Supervisor transition limit reached');
    }
  };
}
