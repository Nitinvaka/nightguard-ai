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

## Read-only dashboard

Run `npm run dashboard:live` to start the local API and React dashboard together. Open [NightGuard](http://127.0.0.1:5173/). Live monitoring reads Supervisor checkpoints. Run `npm run supervisor:inspect` to record an inspection if you have no local shift. The offline demo above uses a separate fixture database.

See the [dashboard guide](docs/dashboard/README.md), [API configuration](docs/dashboard/API.md) and [guided rehearsal](docs/dashboard/DEMO.md). Replaying PR #3 requires a local audit database that is not distributed with the repository.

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

## Supervisor state machine

Phase 6 starts with a pure TypeScript decision layer in `apps/worker/src/supervisor.ts`.
Run `npm test` for the complete suite. After building, run
`node --test apps/worker/dist/supervisor.test.js` for just the transition tests.

1. Call `start` with a unique run ID, repository, absolute drain and deadline times in milliseconds, a model call limit and explicit publication permission. Supply previously claimed task keys from storage.
2. Call `tick` with the current time before dispatch. Store the snapshot and its `assignment` ticket together. Repeated reads of the same ticket never authorize a second dispatch.
3. Return independently verified, typed results through `receive`. Preserve the original ticket. The reducer ignores obsolete tickets and unexpected transitions. Record ignored deliveries separately.
4. After a crash, call `recover` with the original snapshot and reconciled outcome. Unknown patch or publication effects pause for review. Use `resumeTask` during a later shift's RECOVER stage for parked read-only work. Use `nextTask` only after archiving a disposition or transferring a review to a watch list.

The executor must validate external inputs, enforce the repository lock and durable uniqueness,
and reconcile Git and GitHub evidence before reporting success. These operations and live Omega
dispatch are separate integration work. The existing CLI commands still run independently.
An observed human merge requires a matching main scan before the state becomes RESOLVED.

## Supervisor checkpoints

Use `openSupervisor(path)` from `@nightguard/worker` with a dedicated local file such as
`<NIGHTGUARD_HOME>/supervisor.sqlite` outside the Git checkout. Use one canonical path for all
workers. Keep the existing demo and remediation databases separate. The store refuses unrelated
schemas. It uses Node's built-in SQLite, foreign keys, WAL and full synchronous writes.

1. Call `begin(config, now)` once per shift. On restart use `load(run)` and `active(run)`.
   A second active run for the same repository is rejected. Timestamps are UTC epoch milliseconds.
2. Call `claim(run, now)`. Only the caller receiving a ticket may dispatch. The transition to
   PATCH already reserved an attempt. A claim commits the sent marker before any agent work.
3. Run the agent outside SQLite. Call `complete(run, ticket, result, now)` with validated,
   redacted evidence. Each transaction saves the result, task, run, attempt, next pending ticket
   and ordered event together. A duplicate or stale callback cannot consume the current ticket.
4. After confirming the prior worker has stopped, use `reconcile(run, ticket, now, result)`
   for independently verified outcomes. Without a result, interrupted reads receive a fresh ticket.
   Ambiguous Git writes and PR creation pause for operator review. Never blindly replay a sent ticket.
5. Use `advance(run, now)` for clocks or pass true as the third argument to stop. Call
   `release(run, now)` after archiving a disposition or registering a review watch. For parked
   work, call `resume(newRun, baseline, issue, now)` during RECOVER. Model budgets are per shift.
   Attempts belong to the repository, baseline and issue across shifts.

Read `events(run)`, `evidence(ticket.id)` and `attempts(baseline, issue, repository)` for audit.
Always call `close()` on normal exit. Keep credentials, raw prompts and source out of results.
The database serializes claims. The host still needs to establish worker liveness before recovery,
verify external Git and PR evidence, and handle manual intervention for PAUSED runs.
Run the isolated restart drills after building with `node --test apps/worker/dist/checkpoints.test.js`.

## Read-only live inspection

Run `npm run --silent supervisor:inspect` from the repository root. This performs one live
inspection of Nitinvaka/nightguard-ai on main. It requires network access to the public
GitHub and SonarQube Cloud APIs. SQLite writes stay in `supervisor.sqlite` under
`NIGHTGUARD_HOME` or the sibling `.nightguard` directory.

Scout checks GitHub before and after the scan, verifies the Sonar revision and saves the
analysis ID, gate and finding metadata. When findings exist, Strategist reads the saved
snapshot and evaluates each finding in sequence using local evidence. Approval only records
eligibility. The inspection has zero model budget and cannot dispatch Tirion or publish.
No findings skips SELECT. An IDLE outcome ends this single pass and releases the run slot.
API errors and stale revisions produce a nonzero exit code. The reported gate is independent
of whether the inspection completed.

## Local-only maintenance

Set `TIRION_CLI` to a trusted absolute executable path and configure Tirion's provider.
Use a writable `NIGHTGUARD_HOME` outside the repository. Run `npm run supervisor:local`
for one live scan. A clean scan ends IDLE without starting Tirion. Only the reviewed S7773
importer finding at the pinned baseline is eligible. Local-only refers to Git changes.
The normal scan reads GitHub and SonarQube, and Tirion uses its configured model provider.
There is no publisher, remote branch creation, PR, merge or cloud validation in this mode.

To exercise the adapters after the fix has landed, run
`npm run supervisor:local -- replay` with the original commit 3fa9a0c available locally.
Each explicit replay is a new exercise. It creates an isolated Git repository with no
remote, imports the historical commit and its ancestors, and supplies the historical Scout
finding instead of reading current main. This command uses real Tirion and can make up
to two proposal calls. The automated tests substitute a deterministic response.

Guardian tests the baseline before any proposal, then verifies the parent, file scope,
exact substitution, build and test list on the candidate. The output records the local
verdict separately from the overall UNVERIFIED state while publication is disabled.
Find the candidate under the reported evidence directory, in the subdirectory named by
the final component of the candidate branch. Keep the corresponding SQLite file for review.
An uncertain write pauses the run for manual reconciliation. Do not rerun as a recovery
mechanism. Exit code 0 covers IDLE or local acceptance, 2 indicates another disposition,
and 1 indicates an execution error.

## Offline Omega simulation

Run `npm run simulate` for one successful cycle, `npm run simulate -- crash-patch` for a
restart drill, or `npm run --silent simulate -- all` for the JSON report. The CLI uses a
fresh temporary workspace for every scenario and removes it after printing the results.
It never calls a model, executes Git, contacts SonarQube or publishes a PR. All identifiers,
including the observed human merge, are fixtures. The clock advances without sleeping.

| Scenario | Expected outcome |
|---|---|
| success | RESOLVED after the simulated human merge and matching main scan |
| clean | IDLE with no patch attempt |
| retry | RESOLVED on attempt two |
| exhausted | REJECTED after two candidate regressions |
| scope | REJECTED before publication |
| delayed | RESOLVED after one virtual minute and another cloud check |
| unverified | UNVERIFIED because the original issue lacks proof |
| crash-patch, crash-publish | RESOLVED using a saved mock receipt, with one patch and one PR |
| unknown | PAUSED because the interrupted write has no verifiable outcome |

### GitHub Publisher simulation

Run `npm run simulate -- crash-publish` to interrupt the worker after draft creation.
The restarted worker reads the simulated branch and PR from disk. Look for one
`PUBLISH` dispatch and a `PUBLISH` entry in `recovered`.

The Publisher checks the claimed ticket, Tirion's branch and commit, and Guardian's
local verdict. It can create a fresh branch and a draft targeting main. It checks
main and the branch again after each write and accepts only one matching open draft.
Recovery performs reads only. A branch without a confirmed PR pauses for human review.
Guardian checks the draft before and after reading simulated analysis results.

Only the offline simulator supplies a GitHub transport. Local runs keep publication
disabled. There is no force push, automatic merge or live GitHub write in this adapter.

### Read-only GitHub publication preflight

Run `npm run publisher:preflight` to check the live repository and main revision.
To inspect a saved report, pipe up to 1 MiB of UTF-8 JSON into standard input.
The CLI rejects filename arguments. In PowerShell, use

```powershell
Get-Content -LiteralPath .\report.json -Raw -Encoding UTF8 | npm.cmd run --silent publisher:preflight -- --stdin
```

In Bash, use `npm run --silent publisher:preflight -- --stdin < report.json`.
The command reads the candidate ref and
PR history across all states, including merged PRs. It never creates a branch or PR.

Public reads work anonymously. An optional `GITHUB_TOKEN` in the process environment
lets GitHub report repository permissions. Those permissions alone cannot prove a
token can write. Missing push evidence, replay data, a changed baseline or conflicting
PR evidence block a candidate. Exit code 2 means blocked and 1 means inspection failed.
Without a patch the status is `NO_CANDIDATE`. Even `REVIEW_REQUIRED` is advisory.
The supplied JSON is not an authorization record. Preflight has no write operations.

### Manually approved draft publication

`npm run publisher:auth` checks the GitHub account, repository permission and main
revision. It uses a process-scoped `GITHUB_TOKEN` if present, otherwise Git Credential
Manager for Nitinvaka on github.com. Never paste a token into the command line or
commit it. An account permission check cannot guarantee that a token can write.

The local Supervisor and simulator never invoke the live draft command. To review a
finished live run in the default sibling `.nightguard` directory, use
`npm run publisher:draft -- <run-uuid> <full-candidate-sha>` in an interactive terminal.
Review the branch and commit before typing the requested confirmation. This authorizes
a public branch and draft PR against main. No merge operation is available.

The command reads the SQLite checkpoint, rejects historical runs, checks the local
diff and verifies the remote refs and PR history. The empty expected value in Git's
`--force-with-lease=<ref>:` requires the branch to be absent. A per-run claim in
`.nightguard` prevents replay of an interrupted write. A repeat invocation can
recognize a matching draft. If only a branch exists, inspect it manually and retain
the claim. The draft result is recorded separately from the finished local run.
Cloud analysis and review remain separate steps.

Each Omega workflow plans a single assignment from a checkpoint. The engine compares the plan
with the persisted ticket before claiming it. Only the claim winner may invoke the adapter.
The executor records the result before requesting another plan. When the engine yields for a
wait, the host controls the next clock tick. In this one-task demo, the host finishes the shift
after a disposition or an idle scan. An ambiguous write leaves the shift paused.

The CLI reopens the store after a simulated interruption. The integration tests also start a
separate Node process that exits before saving the adapter result. Run
`node --test apps/worker/dist/engine.test.js` after building to repeat these drills.
Omega may warn that replay repeats tools. Its planning step is pure. The simulation stores
external receipts separately from the SQLite checkpoint. Live adapters still need independent
evidence verification and worker liveness checks.

## Phase 6 rehearsal evidence

[PR #3](https://github.com/Nitinvaka/nightguard-ai/pull/3) exercised the quantity
import rule on a dedicated branch. SonarQube Cloud flagged S7773 at `2393543`.
Tirion proposed the one-line change and Guardian verified both revisions locally.
After human approval, the rehearsal branch advanced to `ea28415`. The PR analysis
reported a passing gate, zero open findings and a FIXED resolution for the original
issue. The resulting file tree matched main at `2e23a07`.

The PR-specific adapters are pinned to that rehearsal. Use `npm run simulate` for
repeatable exercises. The rehearsal does not authorize live main publication.
The local shift ends before external publication. `recordRehearsal` imports verified
observations into `rehearsal_audit`, updates the task and attempt in one transaction,
and records unmerged closure separately. The original shift and tickets stay intact.
RESOLVED in this rehearsal refers to the PR finding. Production main verification
still requires an observed merge and a matching scan of main.

## Workspace map

- apps/worker runs live Scout and the offline Omega demo.
- packages/contracts validates findings and summaries with Zod.
- packages/storage deduplicates decisions by repository, baseline and issue key.
- apps/api exposes health and read-only fixture counts.
- apps/dashboard shows the fixture summary and distinguishes disconnected roles.

The fixture supplies the boolean type flag. Live boolean verification and automated recovery are pending. Node 22 may warn about experimental SQLite support. Omega may warn that replay repeats tool calls. Both demo tools are pure and the final SQLite insert is idempotent. This is not a crash recovery test.
