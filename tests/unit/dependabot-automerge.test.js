// @vitest-environment node
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import YAML from 'yaml';

const workflow = YAML.parse(readFileSync('.github/workflows/dependabot-automerge.yml', 'utf8'));
const steps = workflow.jobs['enable-auto-merge'].steps;
const verify = steps.find((step) => step.id === 'pr').with.script;
const merge = steps.at(-1);
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const repository = 'kicobi/anewday';
const sha = 'a'.repeat(40);

function fixture() {
  return {
    run: {
      path: '.github/workflows/ci.yml',
      event: 'pull_request',
      conclusion: 'success',
      head_repository: { full_name: repository },
      head_sha: sha,
      pull_requests: [{ number: 123 }],
    },
    pr: {
      number: 123,
      state: 'open',
      draft: false,
      user: { login: 'dependabot[bot]' },
      base: { ref: 'main', repo: { full_name: repository } },
      head: { sha, repo: { full_name: repository } },
    },
    commits: [
      {
        sha,
        author: { login: 'dependabot[bot]' },
        commit: { verification: { verified: true } },
      },
    ],
  };
}

async function check({ run, pr, commits }) {
  const context = { repo: { owner: 'kicobi', repo: 'anewday' }, payload: { workflow_run: run } };
  const github = {
    rest: { pulls: { get: vi.fn().mockResolvedValue({ data: pr }), listCommits: vi.fn() } },
    paginate: vi.fn().mockResolvedValue(commits),
  };
  const core = { info: vi.fn(), setOutput: vi.fn() };
  const writeFileSync = vi.fn();
  await new AsyncFunction('github', 'context', 'core', 'require', verify)(
    github,
    context,
    core,
    () => ({ writeFileSync })
  );
  return { github, core, writeFileSync };
}

describe('Dependabot auto-merge trust checks', () => {
  it('uses the completed CI trigger and no pull_request_target trigger', () => {
    expect(workflow.on).toEqual({ workflow_run: { workflows: ['CI'], types: ['completed'] } });
    expect(workflow.permissions).toEqual({});
    const checkout = steps.find((step) => step.uses?.startsWith('actions/checkout@'));
    expect(checkout.with.repository).toBe('dependabot/fetch-metadata');
    expect(checkout.with.ref).toMatch(/^[a-f0-9]{40}$/);
    expect(checkout.with['persist-credentials']).toBe(false);
  });

  it('passes only verified live PR data and the tested SHA to subsequent steps', async () => {
    const data = fixture();
    const { github, core, writeFileSync } = await check(data);
    expect(github.rest.pulls.get).toHaveBeenCalledWith({
      owner: 'kicobi',
      repo: 'anewday',
      pull_number: 123,
    });
    expect(github.paginate).toHaveBeenCalledWith(github.rest.pulls.listCommits, {
      owner: 'kicobi',
      repo: 'anewday',
      pull_number: 123,
      per_page: 100,
    });
    expect(JSON.parse(writeFileSync.mock.calls[0][1])).toEqual({
      workflow_run: data.run,
      pull_request: data.pr,
    });
    expect(core.setOutput.mock.calls).toEqual([
      ['number', 123],
      ['head-sha', sha],
    ]);
  });

  it.each([
    [
      'failed CI',
      (data) => {
        data.run.conclusion = 'failure';
      },
    ],
    [
      'push CI',
      (data) => {
        data.run.event = 'push';
      },
    ],
    [
      'another workflow',
      (data) => {
        data.run.path = '.github/workflows/other.yml';
      },
    ],
    [
      'fork CI',
      (data) => {
        data.run.head_repository.full_name = 'someone/anewday';
      },
    ],
    [
      'no associated PR',
      (data) => {
        data.run.pull_requests = [];
      },
    ],
    [
      'ambiguous PR',
      (data) => {
        data.run.pull_requests.push({ number: 124 });
      },
    ],
    [
      'closed PR',
      (data) => {
        data.pr.state = 'closed';
      },
    ],
    [
      'draft PR',
      (data) => {
        data.pr.draft = true;
      },
    ],
    [
      'human PR',
      (data) => {
        data.pr.user.login = 'kicobi';
      },
    ],
    [
      'another base branch',
      (data) => {
        data.pr.base.ref = 'release';
      },
    ],
    [
      'another base repository',
      (data) => {
        data.pr.base.repo.full_name = 'someone/anewday';
      },
    ],
    [
      'fork PR',
      (data) => {
        data.pr.head.repo.full_name = 'someone/anewday';
      },
    ],
    [
      'deleted source repository',
      (data) => {
        data.pr.head.repo = null;
      },
    ],
    [
      'stale CI',
      (data) => {
        data.pr.head.sha = 'b'.repeat(40);
      },
    ],
    [
      'no commits',
      (data) => {
        data.commits = [];
      },
    ],
    [
      'unsigned commit',
      (data) => {
        data.commits[0].commit.verification.verified = false;
      },
    ],
    [
      'unknown commit author',
      (data) => {
        data.commits[0].author = null;
      },
    ],
    [
      'human commit after bot commit',
      (data) => {
        data.commits.push({ ...data.commits[0], author: { login: 'kicobi' } });
      },
    ],
    [
      'head changes during commit lookup',
      (data) => {
        data.commits[0].sha = 'b'.repeat(40);
      },
    ],
  ])('does not enable merging for %s', async (_name, mutate) => {
    const data = fixture();
    mutate(data);
    const { core, writeFileSync } = await check(data);
    expect(core.setOutput).not.toHaveBeenCalled();
    expect(writeFileSync).not.toHaveBeenCalled();
  });
});

describe('Dependabot auto-merge update policy', () => {
  const patch = { packageEcosystem: 'npm_and_yarn', updateType: 'version-update:semver-patch' };
  const minor = { ...patch, updateType: 'version-update:semver-minor' };

  function runMerge(updates) {
    // Stub the only mutating command; execute the actual workflow shell policy.
    return spawnSync(
      'bash',
      ['-e', '-o', 'pipefail', '-c', 'gh() { printf "MERGE:%s\\n" "$*"; }\n' + merge.run],
      {
        env: {
          ...process.env,
          UPDATES: JSON.stringify(updates),
          PR_NUMBER: '123',
          PR_HEAD_SHA: sha,
          GITHUB_REPOSITORY: repository,
        },
        encoding: 'utf8',
      }
    );
  }

  it('enables squash auto-merge for a group of npm patch/minor updates at the tested SHA', () => {
    const result = runMerge([patch, minor]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(
      `MERGE:pr merge 123 --repo ${repository} --auto --squash --match-head-commit ${sha}`
    );
  });

  it.each([
    ['major group member', [patch, { ...patch, updateType: 'version-update:semver-major' }]],
    ['GitHub Actions group member', [patch, { ...patch, packageEcosystem: 'github_actions' }]],
    ['missing metadata', [patch, {}]],
    ['empty metadata', []],
    ['null metadata', null],
    ['non-array metadata', { dependency: patch }],
  ])('keeps %s manual', (_name, updates) => {
    const result = runMerge(updates);
    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain('MERGE:');
    expect(result.stdout).toContain('manual review');
  });
});
