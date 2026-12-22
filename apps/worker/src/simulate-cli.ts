import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scenarios, simulation, SimulatedInterruption, type Scenario } from './simulation.js';

async function run(scenario:Scenario) {
  const dir = mkdtempSync(join(tmpdir(),'nightguard-simulation-'));
  try {
    for (const mode of ['start','restart'] as const) {
      const session = simulation(dir,scenario,mode);
      try { return await session.execute(); }
      catch (error) {
        if (!(error instanceof SimulatedInterruption) || mode === 'restart') throw error;
      } finally {session.close();}
    }
  } finally {rmSync(dir,{recursive:true,force:true});}
}

const chosen = process.argv[2] ?? 'success';
const selected = scenarios.filter(s=>chosen === 'all' || chosen === s);
if (!selected.length) throw Error('Choose all or one of '+scenarios.join(', '));
const reports = [];
for (const scenario of selected) reports.push(await run(scenario));
console.log(JSON.stringify(reports,null,2));
