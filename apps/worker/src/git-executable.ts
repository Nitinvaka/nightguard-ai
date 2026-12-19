import { isAbsolute } from 'node:path';

// Never search the working directory or PATH for Git.
export function gitExecutable(configured = process.env.NIGHTGUARD_GIT): string {
  if (configured === undefined) {
    return process.platform === 'win32' ? 'C:\\Program Files\\Git\\cmd\\git.exe' : '/usr/bin/git';
  }
  if (!isAbsolute(configured) || (process.platform === 'win32' && !/^[A-Za-z]:[\\/]/.test(configured))) {
    throw Error('NIGHTGUARD_GIT must be an absolute path to a trusted local Git executable');
  }
  return configured;
}
