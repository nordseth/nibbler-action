import { lstat, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import * as core from '@actions/core';

const variable = 'NIBBLER_ACTION_LOGIN_DIR';
const state = 'loginDir';
const prefix = 'nibbler-login-';

function runnerTemp(): string {
  if (!process.env.RUNNER_TEMP) throw new Error('RUNNER_TEMP is required for login');
  return process.env.RUNNER_TEMP;
}

async function privateDir(name: string): Promise<string> {
  if (!/^nibbler-login-[a-zA-Z0-9]{6}$/.test(name)) throw new Error('Invalid login directory');
  const dir = join(runnerTemp(), name);
  if (!(await lstat(dir)).isDirectory()) throw new Error('Invalid login directory');
  return dir;
}

export async function buildConfigArgs(): Promise<string[]> {
  const name = process.env[variable];
  return name ? [`--docker-config=${join(await privateDir(name), 'config.json')}`] : [];
}

export async function login(): Promise<void> {
  const password = core.getInput('password', { required: true, trimWhitespace: false });
  core.setSecret(password);
  const registry = core.getInput('registry', { required: true });
  const username = core.getInput('username', { required: true });
  const auth = Buffer.from(`${username}:${password}`, 'utf8').toString('base64');
  core.setSecret(auth);

  const existing = process.env[variable];
  const dir = existing ? await privateDir(existing) : await mkdtemp(join(runnerTemp(), prefix));
  if (!existing) core.saveState(state, basename(dir));

  const config = join(dir, 'config.json');
  const auths = existing ? JSON.parse(await readFile(config, 'utf8')).auths : {};
  const updated = { auths: { ...auths, [registry]: { auth } } };
  // Publish only complete configs; never follow an existing file when writing credentials.
  const next = join(dir, 'config.next');
  await writeFile(next, JSON.stringify(updated), { mode: 0o600, flag: 'wx' });
  await rename(next, config);
  if (!existing) core.exportVariable(variable, basename(dir));
}

export async function cleanup(): Promise<void> {
  // Only the step that allocated the directory owns its post-job cleanup.
  const name = core.getState(state);
  if (name) await rm(await privateDir(name), { recursive: true, force: true });
}
