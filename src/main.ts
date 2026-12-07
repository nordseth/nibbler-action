import * as core from '@actions/core';
import * as exec from '@actions/exec';
import { getNibblerTool } from './nibbler';
import { buildConfigArgs } from './login-config';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

function CreateNibblerArgs() {
  const args = [
    '--from-image', core.getInput('from-image'),
    '--to-images', core.getInput('to-images'),
    '-v'
  ];

  const artifacts = core.getInput('artifacts');
  const appPath = core.getInput('app-path');
  if (artifacts) {
    if (!appPath) {
      throw new Error('app-path is required when artifacts is set');
    }
    args.push('--add', `${artifacts}:${appPath}`);
  }

  if (appPath) {
    args.push('--workdir', appPath);
  }

  const labels = core.getInput('labels');
  if (labels) {
    args.push('--labels', labels);
  }

  const entrypoint = core.getInput('entrypoint');
  if (entrypoint) {
    args.push('--entrypoint', entrypoint);
  }

  const cmd = core.getInput('cmd');
  if (cmd) {
    args.push('--cmd', cmd);
  }

  const user = core.getInput('user');
  if (user) {
    args.push('--user', user);
  }

  return args;
}

(async () => {
  try {
    const nibbler = await getNibblerTool();
    const args = [...CreateNibblerArgs(), ...await buildConfigArgs()];

    const temp = process.env.RUNNER_TEMP;
    if (!temp || !isAbsolute(temp)) throw new Error('RUNNER_TEMP must be an absolute path');
    const dir = await mkdtemp(join(temp, 'nibbler-digest-'));
    try {
      const file = join(dir, 'image-digest');
      await exec.exec(nibbler, [...args, `--digest-file=${file}`]);
      core.setOutput('image-digest', await readFile(file, 'utf8'));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  } catch (error) {
    core.setFailed((error as Error).message);
  }
})();

