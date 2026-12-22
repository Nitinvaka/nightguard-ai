# NightGuard AI · 90-second hackathon walkthrough

Start with `npm run dashboard:live` from the installed monorepo. Open [Overview](http://127.0.0.1:5173/#overview). Keep the terminal open. The server reads the PR #3 audit from the configured local archive. Check [source setup](API.md) before presenting on a different machine.

## Before presenting

Select **PR #3 rehearsal** and check that **Guided demo** appears. It requires six ordered milestones. If the archive is missing, use Live monitoring to describe the available runs and restore the audit before demonstrating PR #3. Return to Live monitoring for the opening.

## Walkthrough

| Time | Action | What to say |
| --- | --- | --- |
| 0–10 s | Show Live monitoring | “NightGuard gives the morning reviewer a record of what the maintenance agents did. The database refresh time and the analyzed revision are separate.” |
| 10–25 s | Select PR #3 rehearsal, then Guided demo | “This is a read-only replay of a real rehearsal. Scout found S7773 on line 4 of the quantity importer.” |
| 25–35 s | Advance to Strategist | “Strategist selected this finding against revision 2393543. Omega limits each task to two attempts.” |
| 35–50 s | Advance to Tirion. Select Split and Show function. | “Attempt one produced ea28415. The only change was using Number.parseInt with the same arguments.” |
| 50–65 s | Advance to Guardian and SonarQube | “The candidate compiled and passed ten tests. The original gate failed. SonarQube passed the candidate and confirmed the issue was fixed.” |
| 65–75 s | Advance to PR #3 | “The rehearsal ended with the pull request closed without merging. The fix was verified on the rehearsal branch.” |
| 75–90 s | Open Morning report and expand the task | “The local shift took 24.2 seconds. Four later audit records are separate. One task was resolved and no decision remains for this shift.” |

Use **Back** to revisit a milestone. **Exit guide** restores the 20-event player. The slider supports arrow keys. On small screens, open Menu to switch views and press Escape to close it. Choose Live monitoring to reset the demonstration. The replay never starts an agent or writes to GitHub.
