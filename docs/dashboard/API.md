# Dashboard API · Phase 7.2

Run `npm run api` at the repository root with Node 22.18+ and installed workspaces. Open [overview](http://127.0.0.1:4317/api/v1/overview). Stop with Ctrl+C. Run `npm run test:api` for temporary SQLite integration tests or `npm run check` for the full build and suite.

The server listens only on loopback. Use a trusted local machine. There is no multi-user authentication. Each v1 request reads one SQLite snapshot using a read-only connection and validates the output with [shared schemas](../../packages/contracts/src/dashboard.ts). HTTP requests never start agents, contact GitHub or SonarQube, migrate a database or approve work. The legacy /health and /api/demo remain independent.

## Source selection

The React client uses /api/v1/live and /api/v1/rehearsal with the same route suffixes below. Each prefix maps to a server-configured file. The rehearsal file defaults to ../outputs/Phase6-PR3-Audit.sqlite and can be overridden with NIGHTGUARD_PR3_DB. The unprefixed /api/v1 routes retain their startup default for compatibility. The following PowerShell example changes that default. The dashboard always opens in live mode and offers the PR #3 switch.

The default live source reads Nitinvaka/nightguard-ai from supervisor.sqlite in NIGHTGUARD_HOME (default ../.nightguard relative to the repository). NIGHTGUARD_DASHBOARD_DB overrides the file. To inspect the separate PR #3 audit, run these commands in a fresh PowerShell window and close that window after stopping the server.

```powershell
$env:NIGHTGUARD_DASHBOARD_SOURCE = 'rehearsal'
$env:NIGHTGUARD_DASHBOARD_DB = (Resolve-Path ..\outputs\Phase6-PR3-Audit.sqlite).Path
npm run api
```

## GET routes under /api/v1

| Route | Read model |
| --- | --- |
| /overview | Active and latest run IDs, review and pause counts, latest saved scan with its own run ID |
| /runs | Runs in insertion order |
| /runs/:id | Run snapshot, current assignment, lastSeq and this run's scan |
| /runs/:id/events | Lifecycle events in sequence order with available actor and task links |
| /runs/:id/findings | Saved scan issues and decisions matching the analysis and revision |
| /runs/:id/report | Run timing and linked tasks with their current verdicts |
| /tasks/:id | Opaque ID from a report or event. Returns baseline, attempts, check counts, PR, candidate proof and audit milestones |

Runs, events, findings and report accept after (default 0) and limit (1–100, default 50). Pass nextCursor back as after while hasMore is true. Scope cursors to one database, route and run. Reset findings pagination if the scan changes. Load the event history from zero and poll from the last rendered sequence. Gaps are valid. A run's lastSeq is a watermark and does not guarantee earlier pages were rendered.

## Evidence and errors

snapshotAt timestamps the read. scan.analyzedAt and scan.revision identify the saved SonarQube evidence. Compare scan.runId with latestRunId before presenting the gate. An older scan can predate a merge. No scan means unknown even when findings is empty. No automatic refresh from upstream occurs. Future Supervisor inspections retain metrics alongside the existing analysis ID and revision. Older rows remain unchanged.

A null metric, diff, heartbeat or duration means unavailable. Elapsed time through the first terminal event remains unclassified until interval evidence exists. Test names and raw logs stay private. Cloud open counts and new issue counts are distinct. A passing gate alone never determines the task verdict.

Invalid parameters return 400, unknown resources 404 and unavailable or incompatible evidence 503. Keep the last successful snapshot labeled stale on failure. Never substitute fixture data.
