import * as core from '@actions/core';
import * as tc from '@actions/tool-cache';
import { familySync, GLIBC, MUSL } from 'detect-libc';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { join } from 'node:path';

type Asset = `linux-${'' | 'musl-'}${'x64' | 'arm64'}`;

const releases = new Map<string, Record<Asset, string>>([
    ['1.17.1', {
        'linux-arm64': '82b6daf6d6df466c304990da6c52633dca1a087f1dd4e9a8f1849cccf3a0c4aa',
        'linux-musl-arm64': 'bceee6cf760e0cc929ea18ed9b062e70f25f6ff574e93e9afa36c4a7c3c49f64',
        'linux-musl-x64': '137226aae71a20d989eff9dd588e359bdd4508de49a509f3a8caa47bcbd3ab0e',
        'linux-x64': 'd2c74a69a92e58e891d8e06d0869eed95eed0df8a2d46b603c99646724b8eaf0',
    }],
    ['1.17.0', {
        'linux-arm64': 'dfdf0d670b31035745067a8c1181d09139df6ec2bccb470b2f14b71baac3606d',
        'linux-musl-arm64': '9cd6e619ec37cf58da3c2779d069c8727059ddc8ac49a2393a435cdb98ace2fe',
        'linux-musl-x64': '0cdc40ce6c9a1a886313e972bc0b1228c4ab9414bbd016b9ff0328684f92b739',
        'linux-x64': 'b40837896185f93cb423b65a626b303f83ca97b6527271357cfa64d913b60711',
    }],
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
