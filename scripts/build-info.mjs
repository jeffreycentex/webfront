// Writes build-info.json at the repo root: the commit being built and when. Read by the server
// (/api/health) and baked into the web app (Settings, About). The commit comes from
// WEBFRONT_COMMIT (deploy/update.sh sets it: releases are built from a copy without .git), else
// from git; it is null when neither is available (e.g. a tarball install).
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

function gitCommit() {
  try {
    const sha = execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim();
    if (!/^[0-9a-f]{7,40}$/.test(sha)) return null;
    const dirty =
      execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], {
        stdio: ['ignore', 'pipe', 'ignore'],
      })
        .toString()
        .trim() !== '';
    return dirty ? `${sha}+changes` : sha;
  } catch {
    return null;
  }
}

const fromEnv = process.env.WEBFRONT_COMMIT?.trim();
const commit = fromEnv && /^[0-9a-f]{7,40}(\+changes)?$/.test(fromEnv) ? fromEnv : gitCommit();
const info = { commit, builtAt: new Date().toISOString() };
writeFileSync(
  fileURLToPath(new URL('../build-info.json', import.meta.url)),
  `${JSON.stringify(info, null, 2)}\n`,
);
console.log(`build-info: ${commit ?? 'unknown commit'} at ${info.builtAt}`);
