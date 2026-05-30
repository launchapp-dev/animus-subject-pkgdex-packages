# animus-subject-pkgdex-packages

Animus subject backend for pkgdex package search and metadata.

The plugin queries the public pkgdex JSON API, maps Linux and Unix package records into `pkgdex.package` subjects, and supports local filtering by status, assignee, labels, distribution, repository, architecture, license, query text, and update time.

## Configuration

All settings are optional.

| Environment variable | Description |
| --- | --- |
| `PKGDEX_API_URL` | pkgdex API base URL. Defaults to `https://pkgdex.org/api`. |
| `PKGDEX_QUERY` | Package search query. Defaults to `nginx`. |
| `PKGDEX_SCOPE` | Search scope: `name`, `summary`, `files`, `provides`, or `requires`. |
| `PKGDEX_DISTRO` | Local distro filter such as `Fedora`, `Debian`, or `openSUSE`. |
| `PKGDEX_REPOSITORY` | Local repository name filter. |
| `PKGDEX_ARCH` | Local architecture filter such as `x86_64` or `noarch`. |
| `PKGDEX_LICENSE` | Local license filter such as `MIT` or `GPL`. |
| `PKGDEX_LOCAL_QUERY` | Local text query applied after fetch. |
| `PKGDEX_LIMIT` | Maximum packages to return, 1-250. Defaults to `50`. |

## Development

```bash
npm ci
npm run typecheck
npm test
npm run build
npm run manifest
```

## Install

```bash
animus plugin install launchapp-dev/animus-subject-pkgdex-packages
```
