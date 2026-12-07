import * as core from '@actions/core';
import * as tc from '@actions/tool-cache';
import { familySync, GLIBC, MUSL } from 'detect-libc';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { join } from 'node:path';

type Asset = `linux-${'' | 'musl-'}${'x64' | 'arm64'}`;

const releases = new Map<string, Record<Asset, string>>([
    ['1.16.2', {
        'linux-arm64': '9197855090c2f1f318cf974a4e463a766c4b14ff2ea1922fd2d2d5f245fa034b',
        'linux-musl-arm64': '27969c51c0503c5577d2ee01cbc1e7055a1f0f3dfb7cdd635983f084a100a4dd',
        'linux-musl-x64': '20294ea16eb671928a2987862142bd30218cef79ea1999142a71be630cda37e1',
        'linux-x64': 'd34254d56c70620af46f8d74d1bc775a2511c5b00c6e0b3bd21047637aef2b68',
    }],
]);

export function selectAsset(platform: string, arch: string, libc: string | null): Asset {
    if (platform !== 'linux' || (arch !== 'x64' && arch !== 'arm64') ||
        (libc !== GLIBC && libc !== MUSL)) {
        throw new Error(`Unsupported Nibbler platform: ${platform}/${arch}/${libc}`);
    }
    return `linux-${libc === MUSL ? 'musl-' : ''}${arch}`;
}

export async function install(version: string, asset: Asset, checksum: string,
    tools = { downloadTool: tc.downloadTool, extractTar: tc.extractTar }): Promise<string> {
    if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
        throw new Error('Expected an exact Nibbler version (without v prefix)');
    }
    const pinned = releases.get(version)?.[asset];
    if (checksum && (!/^[0-9a-f]{64}$/i.test(checksum) || (pinned && checksum.toLowerCase() !== pinned))) {
        throw new Error(`Invalid or conflicting nibbler-sha256 for ${version} ${asset}`);
    }
    const expected = pinned || checksum.toLowerCase();
    if (!expected) {
        throw new Error(`No pinned digest for ${version} ${asset}; provide a trusted nibbler-sha256`);
    }

    // Never use an existing executable from the runner tool cache.
    const url = `https://github.com/nordseth/Nibbler/releases/download/v${version}/Nibbler.${version}_${asset}.tar.gz`;
    const archive = await tools.downloadTool(url);
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(archive)) hash.update(chunk);
    if (hash.digest('hex') !== expected) {
        throw new Error(`Nibbler archive SHA-256 mismatch for ${version} ${asset}`);
    }
    return join(await tools.extractTar(archive), 'nibbler');
}

export function getNibblerTool(): Promise<string> {
    return install(core.getInput('nibbler-version'), selectAsset(process.platform, process.arch, familySync()),
        core.getInput('nibbler-sha256'));
}
