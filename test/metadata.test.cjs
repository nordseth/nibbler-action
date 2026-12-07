const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const image = 'localhost:5000/org/app'
const bundle = path.resolve(__dirname, '../dist/metadata/index.js')

function run(inputs) {
    const dir = fs.mkdtempSync(path.join(__dirname, 'metadata-run-'))
    try {
        const output = path.join(dir, 'output')
        const payload = path.join(dir, 'event.json')
        fs.writeFileSync(output, '')
        fs.writeFileSync(payload, JSON.stringify({ number: 42, repository: { html_url: 'https://example.org/app' } }))
        const result = spawnSync(process.execPath, [bundle], {
            encoding: 'utf8',
            env: {
                ...process.env, GITHUB_OUTPUT: output, GITHUB_EVENT_PATH: payload,
                GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/Feature/foo', GITHUB_SHA: 'abc',
                'INPUT_IMAGE': image, 'INPUT_VERSION': '', 'INPUT_LATEST': 'true', ...inputs
            }
        })
        assert.ifError(result.error)
        const text = fs.readFileSync(output, 'utf8').replace(/\r\n/g, '\n')
        const outputs = Object.fromEntries([...text.matchAll(/^([\w-]+)<<([^\n]+)\n([^\n]*)\n\2$/gm)]
            .map(([, key, , value]) => [key, value]))
        return { ...result, text, outputs }
    } finally {
        fs.rmSync(dir, { recursive: true, force: true })
    }
}

for (const [name, inputs, tags] of [
    ['explicit version plus latest', { INPUT_VERSION: 'v1.2-rc_1' }, ['v1.2-rc_1', 'latest']],
    ['explicit version only', { INPUT_VERSION: 'a'.repeat(128), INPUT_LATEST: 'false' }, ['a'.repeat(128)]],
    ['explicit latest only once', { INPUT_VERSION: 'latest' }, ['latest']],
    ['sanitized branch', { INPUT_LATEST: 'false' }, ['latest_feature-foo']],
    ['push of git tag', { GITHUB_REF: 'refs/tags/V1' }, ['latest_v1']],
    ['pull request', { GITHUB_EVENT_NAME: 'pull_request' }, ['pr-42']]
]) {
    test(name, () => {
        const { status, outputs, stdout, stderr } = run(inputs)
        assert.equal(status, 0, stdout + stderr)
        assert.equal(outputs['image-tag'], tags[0])
        assert.equal(outputs.images, tags.map(tag => `${image}:${tag}`).join(','))
        assert.ok(outputs.labels.split(',').includes(`org.opencontainers.image.version=${tags[0]}`))
    })
}

test('invalid inputs fail without publishing any outputs', () => {
    for (const inputs of [
        { INPUT_VERSION: 'latest', INPUT_LATEST: 'false' },
        { INPUT_VERSION: 'v1,other.example/app:latest', INPUT_LATEST: 'false' },
        { INPUT_VERSION: 'v1\n' }, { INPUT_VERSION: '-invalid' },
        { INPUT_VERSION: 'a'.repeat(129) }, { INPUT_IMAGE: `${image},other.example/app` }
    ]) {
        const { status, text } = run(inputs)
        assert.equal(status, 1, JSON.stringify(inputs))
        assert.equal(text, '')
    }
})
