# nibbler-action

GitHub Actions for [Nibbler](https://github.com/nordseth/Nibbler): build an OCI image by adding
files to a base image and push it, without Docker.

The repo has three actions:

| Action | What it does |
| --- | --- |
| `nordseth/nibbler-action@main` | Downloads Nibbler, builds the image and pushes it |
| `nordseth/nibbler-action/login@main` | Stores registry credentials for Nibbler builds in this job |
| `nordseth/nibbler-action/metadata@main` | Generates image tags and OCI labels from the event and ref |

## Example

Publish a .NET app and push it to ghcr.io:

```yaml
permissions:
  contents: read
  packages: write

steps:
  - uses: actions/checkout@v7
  - uses: actions/setup-dotnet@v6
    with:
      dotnet-version: 11.0.x
  - run: dotnet publish MyApp -o artifacts

  - name: login
    uses: nordseth/nibbler-action/login@main
    with:
      registry: ghcr.io
      username: ${{ github.actor }}
      password: ${{ secrets.GITHUB_TOKEN }}

  - name: metadata
    id: metadata
    uses: nordseth/nibbler-action/metadata@main
    with:
      image: ghcr.io/${{ github.repository }}
      image-description: My app

  - name: build and push
    id: nibbler
    uses: nordseth/nibbler-action@main
    with:
      from-image: mcr.microsoft.com/dotnet/aspnet:11.0
      to-images: ${{ steps.metadata.outputs.images }}
      labels: ${{ steps.metadata.outputs.labels }}
      artifacts: artifacts
      app-path: /home/app
      user: app
      entrypoint: dotnet MyApp.dll

  - run: echo "pushed ${{ steps.metadata.outputs.image-tag }} as ${{ steps.nibbler.outputs.image-digest }}"
```

## Inputs

### nibbler-action

| Input | Required | Description |
| --- | --- | --- |
| `from-image` | yes | Base image to build from |
| `to-images` | yes | Comma-separated images to push to, for example the `images` output of `metadata` |
| `labels` | no | Comma-separated `name=value` labels to add |
| `artifacts` | no | Folder to add to the image. Needs `app-path` |
| `app-path` | no | Path in the image for `artifacts`. Also set as the working directory |
| `entrypoint` | no | Image entrypoint |
| `cmd` | no | Image cmd |
| `user` | no | User inside the image |
| `nibbler-version` | no | Nibbler version to download (default `1.16.2`) |

Output: `image-digest`, the digest of the pushed image.

### login

| Input | Required | Description |
| --- | --- | --- |
| `registry` | yes | Registry to log in to |
| `username` | yes | Username |
| `password` | yes | Password or token |
| `nibbler-version` | no | Deprecated for login: accepted for compatibility but ignored |

Use one login step per registry before building. Later logins preserve other registries and
replace credentials for the same registry. Login masks the password and encoded credential
and writes them without running a child command. The build action passes the private
`config.json` under `RUNNER_TEMP` directly to Nibbler with `--docker-config`. It does not merge
with or overwrite `~/.docker/config.json`, or change `DOCKER_CONFIG` for other tools.
The login post-step removes the private directory at job end, including after a failed build.
Without a login step, builds keep Nibbler's normal credential lookup.

### metadata

| Input | Required | Description |
| --- | --- | --- |
| `image` | yes | Image name without tag |
| `version` | no | One image tag matching `[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}`. Lists and whitespace are rejected. If omitted, the tag comes from the event and ref |
| `image-description` | no | Value for the `org.opencontainers.image.description` label |
| `latest` | no | Add `latest` alongside an explicit version (default `true`). Does not affect event-derived tags |

Tags it generates:

| Event | Tags |
| --- | --- |
| `version` set, `latest: true` | `<version>` and `latest` (only once if `version` is `latest`) |
| `version` set, `latest: false` | `<version>` only; an explicit `version: latest` conflicts with this setting and is rejected |
| push | `latest_<branch or tag>`, sanitized and lowercased |
| pull request | `pr-<number>` |

Outputs: `image-tag` (the first tag), `images` (`image:tag` list for `to-images`), and `labels`
(OCI `source`, `revision`, `version` and `description`).

## Runners

The action runs on Linux x64 and arm64, with glibc or musl (Alpine). It downloads the matching
Nibbler release binary. musl needs Nibbler 1.16.2 or later.

## Development

Run `npm ci` and `npm run build`, then commit any changes under `dist/`. On pull requests,
[`dist.yaml`](.github/workflows/dist.yaml) rebuilds the bundles and fails on drift; it does not push fixes.
The [test workflow](.github/workflows/nibbler.yaml) exercises the committed metadata and build
actions on Linux x64, arm64 and Alpine. On PRs and pushes to `main`, it anonymously pulls `mcr.microsoft.com/hello-world`
and verifies the pushed manifest in a job-local HTTPS registry. It does not publish to GHCR.
