import { execFileSync } from 'node:child_process';
import type { Finding, ImportEvidence } from '@nightguard/contracts';
import { importer } from './handoff.js';
import { gitExecutable } from './git-executable.js';

// Collect local evidence outside Omega so replaying triage has no side effects.
export function readImportEvidence(finding: Finding, root:string|URL = new URL('../../../',import.meta.url)): ImportEvidence | undefined {
  if (finding.rule !== 'typescript:S7773' || finding.file !== importer) return;
  const git = (...args: string[]) => execFileSync(gitExecutable(), args, {
    cwd: root, encoding: 'utf8',
    timeout: 5000, stdio: ['ignore', 'pipe', 'ignore']
  }).trim();
  try {
    const revision = git('rev-parse', 'HEAD');
    const blob = git('rev-parse', revision + ':' + importer);
    const clean = git('status', '--porcelain', '--', importer) === '';
    return { revision, blob, clean };
  } catch {
    return undefined;
  }
}
