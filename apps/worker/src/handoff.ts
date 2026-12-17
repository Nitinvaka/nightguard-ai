import { FindingSchema, type Finding } from '@nightguard/contracts';

const targetFile = /^examples\/maintenance-target\/src\/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.ts$/;

export function scout(raw: unknown): Finding {
  return FindingSchema.parse(raw);
}

export function strategist(finding: Finding): 'approve' | 'defer' {
  return finding.rule === 'typescript:S1126' &&
    finding.booleanConfirmed === true &&
    targetFile.test(finding.file)
    ? 'approve'
    : 'defer';
}
