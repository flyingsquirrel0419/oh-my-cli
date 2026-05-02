import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { buildWorkspaceContext } from '../src/context.js';

test('workspace context summarizes project files while ignoring dependency directories', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'oh-my-cli-context-'));
  try {
    await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'demo', scripts: { test: 'node --test' } }));
    await mkdir(path.join(dir, 'src'));
    await writeFile(path.join(dir, 'src', 'index.js'), 'console.log("hi")\n');
    await mkdir(path.join(dir, 'node_modules', 'ignored'), { recursive: true });
    await writeFile(path.join(dir, 'node_modules', 'ignored', 'index.js'), 'ignored\n');

    const context = await buildWorkspaceContext({ cwd: dir });

    assert.equal(context.root, dir);
    assert.equal(context.packageName, 'demo');
    assert.equal(context.fileCount, 2);
    assert.equal(context.languages.JavaScript.files, 1);
    assert.deepEqual(
      context.files.map((file) => file.path).sort(),
      ['package.json', 'src/index.js']
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
