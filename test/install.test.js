import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

test('release package can be installed through install.sh from a tarball URL', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oh-my-cli-install-'));
  try {
    const archiveDir = path.join(dir, 'release');
    const prefix = path.join(dir, 'prefix');

    const pack = spawnSync('sh', ['scripts/package-release.sh', '--out', archiveDir], {
      cwd: process.cwd(),
      encoding: 'utf8',
    });
    assert.equal(pack.status, 0, pack.stderr);

    const archive = path.join(archiveDir, 'oh-my-cli-0.1.0.tar.gz');
    const checksum = (await readFile(`${archive}.sha256`, 'utf8')).split(/\s+/)[0];
    const install = spawnSync('sh', ['install.sh'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        OH_MY_CLI_REPO_URL: `file://${archive}`,
        OH_MY_CLI_SHA256: checksum,
        OH_MY_CLI_PREFIX: prefix,
      },
      encoding: 'utf8',
    });
    assert.equal(install.status, 0, install.stderr);

    const wrapper = path.join(prefix, 'bin', 'oh-my-cli');
    const wrapperCheck = spawnSync('sh', ['-n', wrapper], {
      encoding: 'utf8',
    });
    assert.equal(wrapperCheck.status, 0, wrapperCheck.stderr);
    assert.match(await readFile(wrapper, 'utf8'), /oh-my-cli\.js/);
    await access(path.join(prefix, 'share', 'oh-my-cli', 'bin', 'oh-my-cli.js'));
    await access(path.join(prefix, 'share', 'oh-my-cli', 'docs', 'release.md'));

    const badInstall = spawnSync('sh', ['install.sh'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        OH_MY_CLI_REPO_URL: `file://${archive}`,
        OH_MY_CLI_SHA256: '0'.repeat(64),
        OH_MY_CLI_PREFIX: path.join(dir, 'bad-prefix'),
      },
      encoding: 'utf8',
    });
    assert.notEqual(badInstall.status, 0);
    assert.match(badInstall.stderr, /Checksum mismatch/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('release documentation and workflow publish checksum-backed curl install artifacts', async () => {
  const workflow = await readFile('.github/workflows/release.yml', 'utf8');
  assert.match(workflow, /dist\/oh-my-cli-\*\.tar\.gz/);
  assert.match(workflow, /dist\/oh-my-cli-\*\.tar\.gz\.sha256/);

  const packageJson = JSON.parse(await readFile('package.json', 'utf8'));
  const installScript = await readFile('install.sh', 'utf8');
  assert.match(installScript, /flyingsquirrel0419\/oh-my-cli/);
  assert.match(installScript, new RegExp(`version="\\$\\{OH_MY_CLI_VERSION:-${packageJson.version}\\}"`));
  assert.match(installScript, /releases\/download\/v\$version\/oh-my-cli-\$version\.tar\.gz/);

  const releaseDocs = await readFile('docs/release.md', 'utf8');
  const bannedTemplateTokens = ['YOUR_' + 'REPO_PATH', 'your-' + 'org', 'place' + 'holder'];
  assert.equal(bannedTemplateTokens.some((token) => releaseDocs.toLowerCase().includes(token.toLowerCase())), false);
  assert.match(releaseDocs, /flyingsquirrel0419\/oh-my-cli/);
  assert.match(releaseDocs, /OH_MY_CLI_REPOSITORY/);
  assert.match(releaseDocs, /OH_MY_CLI_SHA256/);
  assert.match(releaseDocs, /curl -fsSL/);
});
