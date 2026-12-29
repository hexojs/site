'use strict';

const fs = require('node:fs');
const path = require('node:path');

// The artifact comes from a PR. Only render known diagnostics, never raw Markdown.
function diagnostic({ type, filename, width, height }) {
  if (typeof filename !== 'string' || !/^[\p{L}\p{N}_. -]{1,150}$/u.test(filename)) return;
  const file = '`' + filename + '`';
  switch (type) {
    case 'format': return file + ' must be a PNG file.';
    case 'missing': return 'Missing screenshot: ' + file;
    case 'extra': return 'No matching theme for ' + file;
    case 'size':
      if (Number.isSafeInteger(width) && Number.isSafeInteger(height)) {
        return `${file} must be 800 × 500 pixels (got ${width} × ${height}).`;
      }
  }
}

async function failureMessage() {
  const fallback = '❌ Tester failed. See the workflow run for details.';
  const report = path.join(process.env.RUNNER_TEMP, 'theme-errors', 'validate_theme.json');
  let file;
  try {
    const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
    file = await fs.promises.open(report, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > 65536) return fallback;
    const errors = JSON.parse(await file.readFile('utf8'));
    if (!Array.isArray(errors) || !errors.length) return fallback;
    const lines = errors.slice(0, 10).map(diagnostic);
    if (lines.some(line => !line)) return fallback;
    return '❌ Theme thumbnail validation failed.\n\n- ' + lines.join('\n- ');
  } catch {
    // Installation, lint or build failures may have no report.
    return fallback;
  } finally {
    if (file) await file.close();
  }
}

module.exports = async ({ github, context, core }) => {
  const { workflow_run: run, repository } = context.payload;
  if (!run.head_repository || !run.head_branch) return;

  // Fork runs can have an empty pull_requests array. Resolve via GitHub, never the artifact.
  const { data } = await github.rest.pulls.list({
    ...context.repo,
    state: 'open',
    head: `${run.head_repository.owner.login}:${run.head_branch}`,
    base: repository.default_branch
  });
  const matches = data.filter(pr =>
    pr.head.repo?.id === run.head_repository.id && pr.head.ref === run.head_branch
    && pr.head.sha === run.head_sha && pr.base.repo.id === repository.id
    && pr.base.ref === repository.default_branch
  );
  if (matches.length !== 1) {
    core.info('Skipping stale, closed or ambiguous pull request.');
    return;
  }

  const { number } = matches[0];
  let message;
  let onlyUpdate = false;
  if (run.conclusion === 'success') {
    const files = await github.paginate(github.rest.pulls.listFiles, {
      ...context.repo, pull_number: number, per_page: 100
    });
    const isTheme = files.some(({ filename }) =>
      filename.startsWith('source/_data/themes/') || filename.startsWith('source/themes/screenshots/')
    );
    onlyUpdate = !isTheme;
    message = isTheme ? '✅ Theme thumbnails validation completed.' : '✅ Tester passed.';
  } else {
    message = await failureMessage();
  }

  core.setOutput('only_update', onlyUpdate);
  core.setOutput('message', `${message}\n\n[View workflow run](${run.html_url})`);
  core.setOutput('number', number);
};
