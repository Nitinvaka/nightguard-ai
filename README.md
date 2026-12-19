# nightguard-ai
An autonomous multi-agent code maintenance system that discovers, prioritizes, fixes and verifies software quality issues overnight.

## Live Scout

After installing dependencies, run `npm run scout` with Git and Node 22.24.0 on PATH. For just the JSON report use `npm run --silent scout`. This command reads the public Nitinvaka/nightguard-ai main branch and SonarQube Cloud project. It needs no token. It does not scan local edits, trigger analysis, change GitHub or write to the fixture database.

Scout checks the remote commit before and after collection, requires a matching SonarQube revision and checks that the analysis ID remains stable. Missing metrics appear as null. Stale analysis, HTTP errors and inconsistent issue pages stop the command with a nonzero exit. Retry after the underlying problem clears.

Each unresolved issue enters the same Omega workflow as the demo. Live findings start with booleanConfirmed set to false until a separate source check can prove the type. This intentionally defers patching. Zero findings means no handoff was needed.

## Offline demo

The offline demo passes two synthetic findings through deterministic Scout and Strategist tools in an Omega workflow. Tirion generated the handoff functions and their tests. The demo makes no model requests, edits no code and publishes nothing. A decision to approve means a finding qualifies for a patch attempt. It does not certify a fix.

## Run locally

Use Node.js 22.24.0 and npm from the repository root.

    npm ci
    npm run check
    npm run demo

Expect one approved finding and one deferred finding. Run the demo again to see both marked already recorded. The default fixture database is in your home directory under .nightguard/demo.sqlite. Set NIGHTGUARD_HOME to an absolute directory outside the checkout to use another location.

Run `npm run api` and `npm run dashboard` in separate terminals after building. Open the local address printed by Vite. Its development server proxies /api/demo to the loopback API on port 4317. Use the same NIGHTGUARD_HOME for the demo and API.

## Live triage

The worker invokes Git directly at `C:\Program Files\Git\cmd\git.exe` on Windows and `/usr/bin/git` elsewhere. For a different installation, set `NIGHTGUARD_GIT` to the absolute path of a trusted Git executable in an administrator-controlled directory. Relative paths are rejected.

Run `npm run scout` from the repository root. Scout checks that GitHub main and the SonarQube analysis agree. For TypeScript S7773 the Strategist allows one reviewed change at line 4 of `examples/maintenance-target/src/order-import.ts`, replacing `parseInt(raw, 10)` with `Number.parseInt(raw, 10)`. The local commit must match the analysis, the importer must be clean, and its Git blob must match the reviewed version. Changes anywhere in this file require a fresh review. Missing Git evidence or a missing line defers the finding.

Approval only permits a patch attempt. Recheck the revision and file before editing. Scout leaves the source untouched.

## Local remediation

Run `npm run remediate` with Git and an authenticated Tirion CLI available. Set `TIRION_CLI` to the executable path if needed. Use the same `NIGHTGUARD_HOME` outside the checkout across runs (default sibling directory `.nightguard`). This directory holds the attempt database and candidate worktrees.

The worker checks live approval, reserves one attempt in SQLite, and requests one replacement line with Tirion tools disabled. It accepts only the exact reviewed substitution. After rechecking GitHub and local evidence it commits the change in a new local worktree and checks the parent, changed path and full contents. The JSON result includes the candidate commit and diff. There is no push, merge or automatic retry.

At most two attempts are available per repository, baseline and issue. A failed proposal allows a second invocation. An interrupted reservation blocks new dispatch until reviewed. A blocked write or completed candidate prevents repeat attempts for that task. Inspect the worktree before validation.

## Guardian validation

Run `npm run guardian -- <full-candidate-sha>` using the same home as remediation. Omit the argument only when SQLite has exactly one candidate. Guardian never calls Tirion or publishes code. It appends evidence to the validations table in remediation.sqlite and prints a JSON report.

Guardian checks the recorded branch, single parent, importer blob, file mode and exact S7773 substitution. It builds temporary copies of the maintenance target from both commits using the installed TypeScript compiler and compares their named tests. This checks the target only. Use `npm run check` for the whole workspace. Temporary directories isolate files but do not sandbox arbitrary code. Use only trusted repository baselines.

Local acceptance requires both builds and identical passing test lists. Final acceptance also requires SonarQube analysis for the candidate branch at the exact commit, an OK quality gate and zero unresolved issues. This strict threshold applies to the single-finding exercise. Exit codes are 0 for ACCEPT, 1 for REJECT or command failure, and 2 for UNVERIFIED. A missing scan can be checked again with the same command without consuming a remediation attempt.

For a published candidate, run `npm run guardian -- <full-candidate-sha> <pr-number>`. Guardian checks the open GitHub PR against the recorded repository, branch, head and main baseline. It verifies the SonarQube PR revision and quality gate before and after reading unresolved PR issues. An ACCEPT verdict covers the proposed change. Check main separately after merging to confirm closure of the original issue.

## Workspace map

- apps/worker runs live Scout and the offline Omega demo.
- packages/contracts validates findings and summaries with Zod.
- packages/storage deduplicates decisions by repository, baseline and issue key.
- apps/api exposes health and read-only fixture counts.
- apps/dashboard shows the fixture summary and distinguishes disconnected roles.

The fixture supplies the boolean type flag. Live boolean verification and automated recovery are pending. Node 22 may warn about experimental SQLite support. Omega may warn that replay repeats tool calls. Both demo tools are pure and the final SQLite insert is idempotent. This is not a crash recovery test.
