# Dependency updates

Dependabot opens weekly npm and GitHub Actions updates on Thursdays at 06:00
Europe/Stockholm. GitHub also opens eligible Dependabot security update PRs.

The `Dependabot auto-merge` workflow enables squash auto-merge for verified,
non-draft Dependabot PRs from this repository targeting `main` when their npm
updates are all classified as patch or minor. A grouped update containing a major
change stays manual. GitHub Actions updates and updates with missing metadata
also stay manual. Security fixes use the same patch/minor policy.

The workflow runs on `workflow_run` after successful pull request CI, using the
workflow definition on `main` and the built-in `GITHUB_TOKEN`. This avoids the
public-repository policy restriction on `pull_request_target` without changing
repository permissions. It checks the current PR against the tested head SHA
and verifies every commit is signed and authored by Dependabot. It never checks
out PR code, restores its caches, or downloads its artifacts. Actions and the
metadata source are pinned to release commits. No personal access token or
additional secret is needed.

The verified live PR response is saved as a temporary event file because
`fetch-metadata` expects a `pull_request` payload. The workflow checks out only
that action's pinned source and runs its bundled entry point with this event;
its own author and signature checks remain enabled. When updating the metadata
action, update the checkout's `ref` and verify its input defaults and entry point.
The merge command also requires the tested head SHA, so a subsequent push cannot
merge under an earlier CI result.

Workflow changes take effect after merging into `main`. For an existing eligible
PR (including one changed from draft to ready), re-run its CI to trigger the
auto-merge check. Until the replacement reaches `main`, the old workflow can
still report startup failures on PR updates.

Keep repository auto-merge enabled and the `Protect main` ruleset active with no
bypass actors. It requires a pull request, an up-to-date branch, and these checks:

- `build-test-audit` from GitHub Actions
- `CodeQL` from GitHub Advanced Security
- `netlify/anewday/deploy-preview` from Netlify

Required approvals are set to zero so eligible updates can merge unattended.
Failed or pending checks block merging. Investigate failed checks on the PR;
the workflow does not repair code, dismiss alerts, or bypass the ruleset.

Major updates require manual review and validation. TypeScript 7 is temporarily
excluded because Svelte Check and typescript-eslint do not support it, and Node
type definitions remain on the Node 22 major used by the repository.

To pause automatic dependency merges, disable the `Dependabot auto-merge`
workflow in GitHub Actions and disable auto-merge on any PRs already queued.
Dependabot will continue opening PRs for review.
