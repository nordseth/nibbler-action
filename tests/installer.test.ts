import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { install, selectAsset } from '../src/nibbler';

test('selects only supported Linux release assets', () => {
    for (const arch of ['x64', 'arm64']) {
        assert.equal(selectAsset('linux', arch, 'glibc'), `linux-${arch}`);
        assert.equal(selectAsset('linux', arch, 'musl'), `linux-musl-${arch}`);
    }
    assert.throws(() => selectAsset('win32', 'x64', null), /Unsupported/);
    assert.throws(() => selectAsset('linux', 'ia32', 'glibc'), /Unsupported/);
    assert.throws(() => selectAsset('linux', 'x64', null), /Unsupported/);
});

test('verifies each download before extraction, including with a populated tool cache', async t => {
    const root = await mkdtemp(resolve('.cache', 'fixture-'));
    const priorCache = process.env.RUNNER_TOOL_CACHE;
    process.env.RUNNER_TOOL_CACHE = root;
    t.after(async () => {
        if (priorCache === undefined) delete process.env.RUNNER_TOOL_CACHE;
        else process.env.RUNNER_TOOL_CACHE = priorCache;
        await rm(root, { recursive: true, force: true });
    });
    const version = '9.9.9';
    const archive = join(root, 'fixture');
    const bytes = 'inert archive fixture';
    const digest = createHash('sha256').update(bytes).digest('hex');
    await writeFile(archive, bytes);
    let downloads = 0, extractions = 0;
    const tools = {
        async downloadTool(url: string) {
            assert.equal(url, `https://github.com/nordseth/Nibbler/releases/download/v${version}/Nibbler.${version}_linux-musl-arm64.tar.gz`);
            downloads++;
            return archive;
        },
        async extractTar(path: string) {
            assert.equal(path, archive);
            return join(root, `extracted-${++extractions}`);
        },
    };
    const run = () => install(version, 'linux-musl-arm64', digest, tools);
    assert.equal(await run(), join(root, 'extracted-1', 'nibbler'));
    const cached = join(root, 'nibbler', version, process.arch);
    await mkdir(cached, { recursive: true });
    await writeFile(join(cached, 'nibbler'), 'unverified cache fixture');
    await writeFile(`${cached}.complete`, '');
    assert.equal(await run(), join(root, 'extracted-2', 'nibbler'));
    await writeFile(archive, 'different fixture');
    await assert.rejects(run, /SHA-256 mismatch/);
    assert.equal(downloads, 3);
    assert.equal(extractions, 2);
});

test('fails closed without a trusted digest and rejects attempts to replace bundled pins', async () => {
    const tools = { downloadTool: assert.fail, extractTar: assert.fail };
    await assert.rejects(install('9.9.9', 'linux-x64', '', tools), /No pinned digest/);
    await assert.rejects(install('9.9.9', 'linux-x64', 'bad', tools), /Invalid or conflicting/);
    await assert.rejects(install('1.16.2', 'linux-x64', '0'.repeat(64), tools), /Invalid or conflicting/);
    await assert.rejects(install('../latest', 'linux-x64', '0'.repeat(64), tools), /exact Nibbler version/);
});
