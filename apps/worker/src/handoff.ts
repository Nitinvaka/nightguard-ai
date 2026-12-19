import { FindingSchema, type Finding, type ImportEvidence } from '@nightguard/contracts';

const targetFile = /^examples\/maintenance-target\/src\/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.ts$/;

export function scout(raw: unknown): Finding {
  return FindingSchema.parse(raw);
}

export const importer = 'examples/maintenance-target/src/order-import.ts';
// Reviewed file with one unshadowed parseInt(raw, 10) on line 4.
// Any change requires a fresh review before extending the allowlist.
export const reviewedBlob = '10412599da17d75c84f1814c41be8f03b83d6654';

export function strategist(finding: Finding, evidence?: ImportEvidence): 'approve' | 'defer' {
  if (finding.rule === 'typescript:S7773') {
    return finding.file === importer && finding.line === 4 &&
      evidence?.clean === true && evidence.revision === finding.baseline &&
      evidence.blob === reviewedBlob ? 'approve' : 'defer';
  }
  return finding.rule === 'typescript:S1126' &&
    finding.booleanConfirmed === true &&
    targetFile.test(finding.file)
    ? 'approve'
    : 'defer';
}
