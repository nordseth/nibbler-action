const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');

const dist = path.resolve(__dirname, '../dist');

function fixture(t) {
  const root = fs.mkdtempSync(path.resolve('.login-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const env = {
    PATH: process.env.PATH, HOME: root, USERPROFILE: root,
    DOCKER_CONFIG: path.join(root, '.docker'), RUNNER_TEMP: path.join(root, 'runner temp'),
    GITHUB_ENV: path.join(root, 'env'), GITHUB_STATE: path.join(root, 'state'),
    GITHUB_OUTPUT: path.join(root, 'output'), RUNNER_TOOL_CACHE: path.join(root, 'cache'),
    'INPUT_NIBBLER-VERSION': '1.16.2', 'INPUT_FROM-IMAGE': 'base', 'INPUT_TO-IMAGES': 'dest',
  };
  if (process.platform === 'win32') {
    Object.assign(env, { SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec, PATHEXT: process.env.PATHEXT });
  }
  for (const dir of [env.DOCKER_CONFIG, env.RUNNER_TEMP]) fs.mkdirSync(dir);
  for (const file of [env.GITHUB_ENV, env.GITHUB_STATE, env.GITHUB_OUTPUT]) fs.writeFileSync(file, '');
  const homeConfig = path.join(env.DOCKER_CONFIG, 'config.json');
  fs.writeFileSync(homeConfig, '{"untouched":true}');

  function run(entry, extra = {}) {
    const result = spawnSync(process.execPath, [path.resolve(dist, entry)], {
      cwd: root, env: { ...env, ...extra }, encoding: 'utf8',
    });
    assert.ifError(result.error);
    return result;
  }

  function login(registry) {
    const password = ` ${randomUUID()} `;
    const auth = Buffer.from(`fixture:${password}`).toString('base64');
    const result = run('login/index.js', { INPUT_REGISTRY: registry, INPUT_USERNAME: 'fixture', INPUT_PASSWORD: password });
    const lines = result.stdout.split(/\r?\n/);
    for (const value of [password, auth]) assert.ok(lines.includes(`::add-mask::${value}`), 'mask missing');
    const logs = lines.filter(line => !line.startsWith('::add-mask::')).join('\n') + result.stderr;
    for (const value of [password, auth]) assert.ok(!logs.includes(value), 'credential in action output');
    assert.ok(!logs.includes('[command]'), 'login launched a command');
    return { status: result.status, auth };
  }

  return { root, env, run, login, homeConfig };
}

async function installBuildProbe(root) {
  const probe = path.join(root, process.platform === 'win32' ? 'nibbler.cmd' : 'nibbler');
  const body = `require('node:fs').writeFileSync('argv.json', JSON.stringify(process.argv.slice(2)));
const file = process.argv.find(arg => arg.startsWith('--digest-file=')).slice('--digest-file='.length);
require('node:fs').writeFileSync(file, 'digest');
if (process.env.PROBE_FAIL) process.exitCode = 1;`;
  if (process.platform === 'win32') {
    fs.writeFileSync(path.join(root, 'probe.cjs'), body);
    fs.writeFileSync(probe, `@"${process.execPath}" "%~dp0probe.cjs" %*\r\n`);
  } else {
    fs.writeFileSync(probe, `#!/usr/bin/env node\n${body}`, { mode: 0o700 });
  }
  // Substitute only the installer in a test bundle; production never executes a cached probe.
  const entry = path.join(root, 'build.cjs');
  await require('esbuild').build({
    entryPoints: [path.resolve(__dirname, '../src/main.ts')], outfile: entry, bundle: true, platform: 'node',
    plugins: [{ name: 'fixture-installer', setup(build) {
      build.onResolve({ filter: /^\.\/nibbler$/ }, () => ({ path: 'installer', namespace: 'fixture' }));
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
        contents: `export const getNibblerTool = async () => ${JSON.stringify(probe)};`,
      }));
    } }],
  });
  return { entry, argv: () => JSON.parse(fs.readFileSync(path.join(root, 'argv.json'), 'utf8')) };
}

test('build reports the digest without touching the workspace file and cleans up on success or failure', async t => {
  const { root, env, run } = fixture(t);
  const { entry, argv } = await installBuildProbe(root);
  const existing = path.join(root, 'image-digest');
  fs.writeFileSync(existing, 'keep');
  const paths = [];
  for (const fail of [false, true]) {
    fs.writeFileSync(env.GITHUB_OUTPUT, '');
    assert.equal(run(entry, fail ? { PROBE_FAIL: '1' } : {}).status, fail ? 1 : 0);
    const file = argv().find(arg => arg.startsWith('--digest-file=')).slice('--digest-file='.length);
    assert.equal(path.dirname(path.dirname(file)), env.RUNNER_TEMP);
    paths.push(file);
    assert.deepEqual(fs.readdirSync(env.RUNNER_TEMP), []);
    assert.equal(fs.readFileSync(existing, 'utf8'), 'keep');
    const output = fs.readFileSync(env.GITHUB_OUTPUT, 'utf8');
    if (fail) assert.equal(output, '');
    else assert.match(output, /^image-digest<<([^\r\n]+)\r?\ndigest\r?\n\1\r?\n$/);
  }
  assert.notEqual(paths[0], paths[1]);
});

test('build uses only the job config; repeated logins merge and the owner cleans up', async t => {
  const { root, env, run, login, homeConfig } = fixture(t);
  const { entry, argv } = await installBuildProbe(root);
  assert.equal(run(entry).status, 0);
  assert.ok(!argv().some(arg => arg.startsWith('--docker-config')));

  const first = login('one.example');
  assert.equal(first.status, 0);
  const directory = fs.readFileSync(env.GITHUB_ENV, 'utf8').split(/\r?\n/)[1];
  const ownerState = fs.readFileSync(env.GITHUB_STATE, 'utf8').split(/\r?\n/)[1];
  assert.equal(directory, ownerState);
  env.NIBBLER_ACTION_LOGIN_DIR = directory;
  const config = path.join(env.RUNNER_TEMP, directory, 'config.json');
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(path.dirname(config)).mode & 0o777, 0o700);
    assert.equal(fs.statSync(config).mode & 0o777, 0o600);
  }

  fs.writeFileSync(env.GITHUB_STATE, '');
  const second = login('two.example');
  const replacement = login('one.example');
  assert.equal(second.status, 0);
  assert.equal(replacement.status, 0);
  assert.equal(fs.readFileSync(env.GITHUB_STATE, 'utf8'), '');
  assert.equal(run('login/post.js').status, 0);
  const { auths } = JSON.parse(fs.readFileSync(config, 'utf8'));
  assert.ok(auths['one.example'].auth === replacement.auth && auths['two.example'].auth === second.auth);
  assert.equal(run(entry).status, 0);
  assert.ok(argv().includes(`--docker-config=${config}`));

  assert.equal(run('login/post.js', { STATE_loginDir: ownerState }).status, 0);
  assert.ok(!fs.existsSync(path.dirname(config)));
  assert.equal(fs.readFileSync(homeConfig, 'utf8'), '{"untouched":true}');
});

test('failed login leaves no credentials after the owner post-step', t => {
  const { env, run, login } = fixture(t);
  assert.equal(login('one.example').status, 0);
  const name = fs.readFileSync(env.GITHUB_STATE, 'utf8').split(/\r?\n/)[1];
  env.NIBBLER_ACTION_LOGIN_DIR = name;
  // An incomplete previous write must not be overwritten.
  fs.writeFileSync(path.join(env.RUNNER_TEMP, name, 'config.next'), '');
  assert.notEqual(login('two.example').status, 0);
  assert.equal(run('login/post.js', { STATE_loginDir: name }).status, 0);
  assert.deepEqual(fs.readdirSync(env.RUNNER_TEMP), []);
});
