# Contributions

An OpenClaw plugin for reviewing who did what across collaborative Git projects. The
local Git branch supplies commit evidence, not an identity or an effort score.

## Setup

Use an isolated Gateway first. Notify participants and obtain consent where required before collecting
session excerpts. Use a dedicated private directory and database per team or
trusted Gateway.
For an operator-approved installation, link this package with
`openclaw plugins install --link /absolute/path/to/contributions`.
Merge these fields into the plugin entry's config (illustrative values):

```json
{
  "database": "/private/operator-only/contributions-team-a/ledger.sqlite",
  "allowModelReview": false,
  "bindings": [{
    "sessionKey": "agent:main:EXACT-SESSION-KEY",
    "repository": "/absolute/path/to/task-worktree",
    "branch": "openclaw/task-worktree",
    "base": "0123456789abcdef0123456789abcdef01234567"
  }]
}
```

Set `captureAllSessions: true` to capture new inbound messages and tool-call
metadata automatically across this Gateway, without session bindings. It
excludes incognito sessions and does not import earlier conversation history.
Leave the setting off to capture only explicitly bound sessions. Model review
is a separate, off-by-default setting; enable it only when the captured content
may be sent to the Gateway's configured model. Git and PR operations still
require a worktree binding.

Use the actual worktree and initial base commit for each session. Capture starts
at opt-in; it does not backfill transcripts. Sync before worktree cleanup or
squash/rebase. Local capture is independent of GitHub reconciliation. Git author
metadata is not participant identity. Missing correlation means the evidence
may be incomplete.

## Control UI

Open **Contributions** from the session panel picker as a Gateway administrator.
The panel follows the open session. **Pages → Contributions** opens the sole
captured session when there is only one. If there are several, use the panel
from the session you want to review.

If the active session belongs to an OpenClaw project, **Switch to project**
rolls up the project’s sessions in capture scope. This uses current project
membership; it does not read sessions outside capture scope or historical transcript content.
The model reviews a bounded evidence batch, and citations return to the
source session. Operators can also run `openclaw contributions project SESSION`
or `openclaw contributions aggregate SESSION [SESSION...]` with model review enabled.

**Model findings** load when a session in capture scope is opened and model review
is enabled. Use **Refresh findings** to run another review. Findings are grouped into bulleted lists under each credited participant,
with inline citations and the panel shows how much evidence was considered (up
to 60 records). Message receipts can link back to the session transcript;
the capture hook does not provide the exact Gateway transcript entry ID.

**Share of attributed contributions** counts distinct findings attributed to
humans. Work performed by an agent counts toward the human whose cited message
requested it. Tool calls do not count separately; findings without a supported
single human attribution stay visible but out of the pie. Percentages count
findings in the reviewed evidence, not effort. The standalone evidence list is
hidden; source links are placed on the phrases they support.

Enable model summaries only when participants and applicable policy allow
sending a bounded evidence batch to the Gateway's configured model. Keep
a private database per team. Older review rows are left untouched and ignored.

## GitHub reconciliation (PR number required)

Run `openclaw contributions reconcile SESSION OWNER/REPO PR-NUMBER`
after `sync`. Use the **base** repository even for a fork PR. This uses
read-only GitHub REST requests through an authenticated `gh` with access to the
repository. It never pushes or sends session excerpts to GitHub.

The ledger keeps one row per session/repository/PR. Each refresh matches
recorded session SHAs against the PR's original commit list and records the
GitHub verification status and reason for each match. For a merged PR it
separately records the SHA GitHub reports as the merge result, plus that
commit's independent verification status. This works for squash merges
without pretending the original SHAs landed unchanged. An open PR's test
merge is never treated as landed. A capped/incomplete PR listing cannot
prove that a SHA is absent. Re-run after the PR merges or its head changes.

Verification is GitHub's recorded signature assessment, not local keyring
verification, proof of contribution authorship, or evidence of who reviewed
the PR. Reconciliation never awards credit. It does not match rewritten SHAs
by diff similarity, fetch review events, or publish the ledger.

## Operator CLI (optional)

`openclaw contributions sync SESSION`, `inspect SESSION`, and
`reconcile SESSION OWNER/REPO PR-NUMBER` are available for diagnostics.
The native UI is the primary workflow. The Iron Bird adapter is not included.

## Checks

`npm test` exercises a real temporary Git worktree and the SQLite ledger.
`openclaw plugins validate --root "$PWD" --entry index.mjs` validates metadata.

## Optional evidence feeds (v1)

Set `evidenceFeeds` to up to eight absolute, operator-trusted file paths.
Each JSON object declares `version: 1`, `provider`, lowercase GitHub
`repository`, PR `number`, source `head` SHA, ISO `fetchedAt`, and a
`records` array (up to 150 entries: `kind` of review/check, numeric `key`,
`status`, and optional `label`). A feed must be no older than 24 hours and
match a reconciled PR with at least one matching session commit. Receipts
appear as source links and are not sent to the model. The feed is not a
signed attestation; configure only paths writable by trusted operators or
adapters. No Iron Bird package is required.
