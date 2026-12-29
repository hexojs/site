'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const feedback = require('./pr-feedback');

async function simulate({ conclusion = 'success', filename = 'source/docs/plugins.md', sha = 'abc', repoId = 2 } = {}) {
  const run = {
    head_repository: { id: 2, owner: { login: 'contributor' } },
    head_branch: 'theme', head_sha: 'abc', pull_requests: [],
    conclusion, html_url: 'https://github.com/hexojs/site/actions/runs/1'
  };
  const context = {
    repo: { owner: 'hexojs', repo: 'site' },
    payload: { workflow_run: run, repository: { id: 1, default_branch: 'master' } }
  };
  const github = {
    rest: { pulls: {
      list: async ({ head, state, base }) => {
        assert.equal(head, 'contributor:theme');
        assert.equal(state, 'open');
        assert.equal(base, 'master');
        return { data: [{
          number: 42, head: { repo: { id: repoId }, ref: 'theme', sha },
          base: { repo: { id: 1 }, ref: 'master' }
        }] };
      }
    } },
    paginate: async () => [{ filename }]
  };
  const outputs = {};
  const core = { info() {}, setOutput(key, value) { outputs[key] = value; } };
  await feedback({ github, context, core });
  return outputs;
}

test('fork PRs get theme feedback, docs only update existing comments', async () => {
  const theme = await simulate({ filename: 'source/themes/screenshots/demo.png' });
  assert.equal(theme.number, 42);
  assert.equal(theme.only_update, false);
  assert.equal((await simulate()).only_update, true);
});

test('skip obsolete commits and different forks', async () => {
  assert.deepEqual(await simulate({ sha: 'newer' }), {});
  assert.deepEqual(await simulate({ repoId: 3 }), {});
});

test('only render structured diagnostics from the failed run', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feedback-'));
  const previous = process.env.RUNNER_TEMP;
  process.env.RUNNER_TEMP = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.RUNNER_TEMP;
    else process.env.RUNNER_TEMP = previous;
    fs.rmSync(dir, { recursive: true });
  });
  const failed = () => simulate({ conclusion: 'failure' });
  assert.match((await failed()).message, /Tester failed/);
  const report = path.join(dir, 'theme-errors', 'validate_theme.json');
  fs.mkdirSync(path.dirname(report));
  fs.writeFileSync(report, JSON.stringify([{ type: 'size', filename: 'demo.png', width: 120, height: 90 }]));
  assert.match((await failed()).message, /120 × 90/);
  fs.writeFileSync(report, '[{"type":"missing","filename":"@everyone","number":100}]');
  const result = await failed();
  assert.equal(result.number, 42);
  assert.doesNotMatch(result.message, /@everyone/);
});
