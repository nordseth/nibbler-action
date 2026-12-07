import * as core from '@actions/core'
import * as github from '@actions/github'
import { PullRequest } from '@octokit/webhooks-types'

function GetTag(version: string, addLatestTag: boolean): string[] {
    if (version) {
        if (version === 'latest' && !addLatestTag) {
            throw new Error('version cannot be latest when latest is false')
        }
        return addLatestTag && version !== 'latest' ? [version, 'latest'] : [version]
    }
    else if (github.context.eventName === 'push') {
        const branchName = github.context.ref.replace('refs/heads/', '').replace('refs/tags/', '')
        const sanitizedBranchName = branchName.replace(/[^a-zA-Z0-9._-]+/g, '-').toLowerCase()

        return [`latest_${sanitizedBranchName}`]
    }
    else if (github.context.eventName === 'pull_request') {
        const pr = github.context.payload as PullRequest
        return [`pr-${pr.number}`]
    }

    return []
}


try {

    const addLatestTag = core.getBooleanInput('latest')
    const version = core.getInput('version', { trimWhitespace: false })

    const tags = GetTag(version, addLatestTag)

    if (tags.length == 0) {
        core.warning('No tag created.')
    }
    else {
        if (!tags.every(tag => /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/.test(tag))) {
            throw new Error('Expected a single valid image tag (maximum 128 characters)')
        }
        const image = core.getInput('image', { required: true })
        if (/[,\s]/.test(image)) {
            throw new Error('Expected one image name without commas or whitespace')
        }
        core.setOutput('image-tag', tags[0])
        core.setOutput('images', tags.map(tag => `${image}:${tag}`).join(','))

        const labels = [
            `org.opencontainers.image.source=${github.context.payload.repository?.html_url}`,
            `org.opencontainers.image.revision=${github.context.sha}`,
            `org.opencontainers.image.version=${tags[0]}`,
            `org.opencontainers.image.description=${core.getInput('image-description')}`
        ]

        core.setOutput('labels', labels.join(','))

        tags.forEach(tag => core.info(`tag: ${tag}`))
    }

} catch (error) {
    core.setFailed((error as Error).message);
}

