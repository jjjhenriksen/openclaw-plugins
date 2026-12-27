# Contributions

An OpenClaw plugin for reviewing who did what across collaborative Git projects. The
local Git branch supplies commit evidence, not an identity or an effort score.

## Setup

Use an isolated Gateway first. Obtain participant consent before collecting
session excerpts. Use a dedicated private directory and database per team.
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

Use the actual worktree and initial base commit for each session. Capture starts
at opt-in; it does not backfill transcripts. Sync before worktree cleanup or
squash/rebase. Local capture is independent of GitHub reconciliation. Git author
metadata is not participant identity. Missing correlation means the evidence
may be incomplete.

## Control UI

Open **Contributions** from the session panel picker as a Gateway administrator.
The panel follows the open session. **Pages → Contributions** lets you select
another opted-in session.

**Ask this session** accepts a question or generates a general summary. It
selects up to 60 records using keyword relevance and recency, then the model
selects and summarizes evidence by meaning within that batch. There is no
embedding index or full-history search. Each finding cites captured sources;
the UI shows how much evidence was included. Source links are validated, but
the model can still misinterpret a source. There are no approval queues,
contribution percentages, or credit decisions.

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
