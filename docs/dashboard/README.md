# NightGuard AI · Dashboard architecture
Run `npm run dashboard:live` · [API configuration](API.md) · [Presenter walkthrough](DEMO.md)

Sections 1–6 record the original design proposal. The implementation notes below describe the available features.

## 1. Start with the operator’s decision

Open [the interactive preview](index.html) directly in a browser. It runs offline. The GitHub and SonarQube links open external pages only when selected. The screen labels distinguish the archived 22 December 2026 evidence from simulated examples. No dashboard action starts a worker, publishes a branch or changes an approval.

| View | First question | Primary interaction |
| --- | --- | --- |
| Overview | Does anything need attention? | Inspect the scan revision and gate, or open a pending review. |
| Live shift | Who is working and how much time remains? | Inspect the current task, attempted candidate and last handoff. |
| Recovery | What was interrupted and can work resume? | Compare saved and recovered SHAs, elapsed interruption, retry budget and next action. |
| Findings | What changed for this issue? | Filter open and fixed issues, then inspect the rule, location, diff and verdict. |
| Reviews | Is this specific change safe to publish? | Review target and checks, then defer or simulate approval. |
| Morning report | What finished and what remains unresolved? | Compare candidate outcomes, time allocation and linked evidence. |

**Preview walkthrough.** Open the overview scan report. Coverage reads “Not reported” because Phase 6 collected no value. Open Findings and compare the PR #3 rehearsal with the PR #4 security fix. Choose Review simulation from Overview, inspect the diff and simulate deferral. Reset and simulate approval. Then visit Live shift and switch between validation, waiting, missing heartbeats and disconnection. Recovery shows the same sample candidate after an interruption. The Morning report uses sample durations because the rehearsal did not measure a full overnight shift.

## 2. Layout and behavior

The desktop rail holds persistent navigation. The top bar always identifies the repository and data mode. A summary leads with the most urgent decision, followed by four metrics, recent events and the four agents. Omega coordinates handoffs. Publisher is an operation with a permission boundary. A future live summary prioritizes missing evidence or a paused task over a green gate.

At 950 px and below, navigation collapses behind the menu. At 730 px and below, metrics form two columns and task evidence precedes events in one column. Details open in a native dialog with a labeled close control and Escape dismissal. Keep diffs readable without relying on color. Show timestamps in Asia/Kolkata (IST), store UTC timestamps, and retain full SHAs in evidence. Only the active worker indicator pulses. Honor reduced motion.

The palette uses a navy background (#0a0d16), raised panels (#111622), lavender actions (#a992ff), mint success (#60e5bb), amber attention (#ffcd7c) and rose removals (#ff9caa). Pair each state with text. Keep the night illustration decorative. Mobile and desktop browser review remains a release check.

## 3. Proposed data flow

    Scout / Strategist / Tirion / Guardian
                      ↕
               Omega Supervisor  →  SQLite checkpoints and evidence
                                              ↓ read-only
                                     packages/storage
                                              ↓
                                  apps/api · Fastify on loopback
                                              ↓ validated JSON
                                  apps/dashboard · React + Vite

The existing dashboard polls /api/demo for fixture counts. Preserve that route until the new views have independent integration tests. The preview HTML is a design reference. Build the production UI as typed React components and render API values as escaped text. Never interpolate live findings into HTML strings.

| Layer | Proposed responsibility |
| --- | --- |
| packages/contracts | Zod schemas for source, revision, gate, task, attempt, check, event, timing intervals and freshness. Validate both API responses and client reads. |
| packages/storage | Open the configured Supervisor database read-only. Read a consistent snapshot and sequence watermark in one transaction. Do not invoke schema creation or migration from an HTTP request. |
| apps/api | Bind to loopback. Return allowlisted fields only. Omit tokens, prompts, working paths, environment variables, raw SQLite rows and unrestricted Git output. |
| apps/dashboard | AppShell, SourceBadge, ShiftSummary, AgentHandoffs, EventList, RecoveryPanel, FindingDetail, ReviewDialog and MorningReport. Keep route, filters and selected run in browser state. |

## 4. Step 7.2 API contract proposal

All routes below are GET requests. The server chooses the database and authorized repository. Reject unknown identifiers and invalid paging. No route takes a filesystem path or a command.

| Route | Response |
| --- | --- |
| /api/v1/overview | source, repository, branch, revision, analyzedAt, gate, nullable metrics, activeRunId, pendingReviews and snapshotAt |
| /api/v1/runs/:id | shift state and deadline, latest heartbeat, task, attempt, assignment, candidate, resume step, wakeAt and lastSeq |
| /api/v1/runs/:id/events?after=42 | Ordered events with seq, recordedAt, actor, step, taskId and safe summary, plus next cursor and hasMore |
| /api/v1/tasks/:id | Candidate history with parent and head, scoped diff, named test outcomes, gate revision, original issue proof and PR reference |
| /api/v1/runs/:id/report | Shift interval, measured durations, incomplete intervals, per-task verdicts and next actions |

Use opaque URL-safe task IDs. The current task key is composite. Resolve it server-side. Include an explicit source such as live, rehearsal, archived or simulated on every response. Never combine IDs or totals across databases. The Phase 6 PR #3 records live in a separate rehearsal database. The final main scan is an exported report. Neither is an automatic production data feed.

**Storage gaps.** Existing runs, tasks, attempts, assignments, evidence and events support the workflow timeline. Join event.assignment to assignments.ticket for the actor when present. Preserve unassigned lifecycle events. The scan result does not retain every dashboard metric. Add a versioned scan summary keyed by repository, branch, revision and analysis ID. Add explicit worker heartbeat, availability intervals and approved diff evidence before showing those as measured data. Return null for unavailable values. Never infer precise uptime or zero duplicate writes from missing records.

## 5. Freshness and recovery

1. Load a consistent snapshot and remember its lastSeq. Poll every five seconds while visible. Abort overlapping requests on navigation. Stop polling when hidden and catch up on return.
2. Deduplicate by run ID and event sequence. Sequences can have gaps across runs. Advance the cursor only after successful validation and rendering. Read all available pages before claiming that the timeline is current. Refetch a snapshot if the cursor expires or the run changes.
3. On network failure immediately show Disconnected, retain and timestamp the last known evidence and freeze animations. On a reachable API with two missed 60-second heartbeats show Worker unknown. Require separate liveness evidence before recovery. Closing the tab never stops Omega.
4. WAIT displays the reason and next check. PAUSED displays the uncertain operation and requests reconciliation. BLOCKED displays the unmet prerequisite. UNVERIFIED retains the candidate and missing evidence. A passing PR gate alone cannot mark a production task resolved.
5. Report active, waiting, blocked and offline intervals without overlap. Show unknown intervals separately. When a scan fails, show unavailable findings. Only an exact revision with a complete issue list can justify a zero count.

## 6. Review boundary and release checks

Step 7.2 is read-only. The preview’s choices reset on reload. Later approval work must bind the decision to the authenticated reviewer, repository, run, issue, parent, candidate, destination and expiry. Recheck all evidence server-side, reject stale decisions, prevent duplicate execution and persist an audit record. Approval to publish never authorizes merging. Keep merge control in GitHub.

Before connecting real data, test unchanged polls, duplicate events, run switches, incomplete pages, delayed scans, missing heartbeats, disconnect and recovery on the last attempt. Check mixed verdicts and a null coverage value. Verify keyboard focus, Escape, narrow-screen navigation, reduced motion and long filenames on desktop and mobile. Run a read-only API test proving that viewing the dashboard cannot mutate a checkpoint or invoke an agent.

## Phase 7.3 · Running the React dashboard

From the repository root run `npm run dashboard:live` with installed workspaces. Open [NightGuard](http://127.0.0.1:5173/) and keep the terminal open. Ctrl+C stops both local servers. The command uses ports 5173 and 4317. Stop any standalone API or dashboard before starting it. To replay PR #3 use the [API guide](API.md) environment variables and substitute this command for `npm run api`.

Overview follows the active or latest run. Use the shift selector to inspect older runs. Live shift displays recorded transitions, assignments and the two-attempt budget. Findings reflects the original scan revision. Morning report shows linked task outcomes, so a failing original scan may have a resolved remediation. Repository review and pause counts remain global.

The visible page polls five seconds after the prior request finishes. It catches up when visible again. During an outage the last successful snapshot stays labeled stale. Dispatched means a saved assignment exists and does not prove worker liveness. The read-only interface has no publication or approval controls.

The React integration test is part of `npm test`. To run it alone after building the API use `node --test apps/dashboard/dashboard.test.mjs`.

## Phase 7.4 · Evidence and recovery

Open Remediation evidence from the menu or Morning report. The selected shift determines which tasks are linked. Each task shows its current verdict, including later attempts or audit records. The client checks the issue, baseline, candidate, run, step and attempt against the report before displaying details. If a task changes during polling, details can become unavailable until the next consistent read. The saved scan can still show the original finding after a candidate fixes it.

Recovery is read-only. A scheduled check appears only in WAIT. A missing heartbeat alone cannot establish an interruption. Compare saved revisions with independent Git and GitHub evidence before retrying an uncertain operation. A repository count can include tasks outside the selected shift.

## Phase 7.5 · Historical rehearsal

Choose **PR #3 rehearsal** above Overview and use **Next step** or a numbered stage. Follow S7773 from the original scan through selection, the candidate, local validation, candidate analysis and closure. **View evidence** opens the relevant record. The initial gate and open count describe the baseline. Candidate verification is separate. This walkthrough reads the PR #3 audit and never runs an agent or writes to GitHub.

Choose **Live monitoring** to return to the latest shift and resume five-second polling. Switching resets the selected shift, timeline and task details. Reloading starts in live mode. An unavailable archive never falls back to live evidence. The audit file is local and is not distributed with the project.

## Phase 7.6 · Execution replay

In **PR #3 rehearsal**, start **Play** to see the saved events in sequence. The numbered event slider and previous/next buttons seek individual records. Select a node to jump to its milestone, **Next step** to skip to the next milestone, or Omega to rewind. Seeking pauses playback. The Guardian shortcut jumps to candidate validation. The earlier Guardian baseline check is also visible during playback.

Purple handoffs show dispatches from Omega. Mint handoffs show results. Dashed lines indicate later audit records, including publication, cloud verification, acceptance and closure. These records were imported after the local shift ended. Each card shows its recorded IST timestamp. The player preserves event order even when timestamps match.

At 1× each interval is clamped to 1.3–3.5 seconds for readability. The speed selector scales this presentation time. No events are generated. Switching away from the page pauses playback, and leaving the view resets the player. Reduced-motion settings suppress moving handoffs while retaining the selected node and event text.

## Phase 7.7 · PR #3 code comparison

In PR #3 rehearsal, select Scout to see the flagged line, Tirion to reveal the correction, Guardian for local checks and SonarQube for the matching cloud verdict. Scroll below the playback controls. Use Unified, Split, Original or Corrected to inspect the change. Show function includes lines 1–7. Split stacks on narrow screens. Remediation evidence shows the complete historical comparison independently of playback.

The reviewed excerpt in apps/dashboard/src/pr3.json comes from examples/maintenance-target/src/order-import.ts at 2393543864694c3c675f50f47528fbd0c798f01b and its child ea284153c6d61252bf98d5491301238a73c8e5fe. It is a bundled historical example. SQLite supplies the run, finding, attempts and validation results. The viewer checks the rehearsal source, run, issue, rule, path, line, baseline and candidate before displaying code. Live tasks do not use this excerpt. The dashboard never invokes Git or reads arbitrary source paths.

## Phase 7.8 · Morning report

Select a live shift or PR #3 rehearsal and open Morning report. The report covers one saved shift in IST. Expand task outcomes for attempts, Guardian checks and a link to the comparison. Filter agent activity by actor to inspect individual dispatches and results. The full timeline includes unassigned lifecycle and audit events.

The original scan is pinned to the selected shift. A gate improvement requires a matching finding, baseline and candidate analysis. Task verdicts reflect the latest recorded task state and can include later work. Needs attention counts reviewable or interrupted tasks, unlinked findings and any separate shift blocker. Repository totals appear separately. These links never trigger approvals.

Execution ends at the first recorded terminal event. Later audit records are excluded. When activity intervals are unavailable, the duration remains unclassified. Unknown timing is never treated as zero.

## Phase 7.9 · Guided demo

Follow the [90-second presenter walkthrough](DEMO.md). The guided controls are available when all six milestones appear in order. They advance manually and retain the archived evidence labels. The regular replay is still available independently.
