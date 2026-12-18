import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Runs deploy/test/node.test.sh: deploy/node.sh (the Node.js install/refresh used by install.sh
 * and update.sh) against a fake nodejs.org folder. Skipped where bash, xz or sha256sum is
 * missing.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const has = (cmd: string) => spawnSync('sh', ['-c', `command -v ${cmd}`]).status === 0;

describe('deploy/node.sh', () => {
  it.skipIf(!has('bash') || !has('xz') || !has('sha256sum'))('passes its shell tests', () => {
    const r = spawnSync('bash', [path.join(root, 'deploy/test/node.test.sh')], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(r.stderr + r.stdout).toContain('all node tests passed');
    expect(r.status).toBe(0);
  });
});
