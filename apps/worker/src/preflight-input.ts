import type { Report } from './preflight.js';

export async function readReport(args:readonly string[],input:AsyncIterable<Buffer>):Promise<Report|undefined> {
  if (args.length===0) return;
  if (args.length!==1 || args[0]!=='--stdin') {
    throw Error('Expected no arguments or --stdin with a piped Supervisor report');
  }
  const chunks:Buffer[]=[];
  let bytes=0;
  for await (const chunk of input) {
    bytes+=chunk.length;
    if (bytes>1024*1024) throw Error('Report exceeds 1 MiB');
    chunks.push(chunk);
  }
  const report=JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/,''));
  if (typeof report?.run!=='string' || !report.run || typeof report.source!=='string' ||
      !Number.isSafeInteger(report.attempts) || typeof report.outcome!=='string') {
    throw Error('Invalid Supervisor report');
  }
  return report;
}
