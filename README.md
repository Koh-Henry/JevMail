# JevMail

JevMail ranks your Outlook inbox with [Jev](docs/jev.md) from TypeSafe AI, in two forms:

- **For AI assistants.** A local MCP server and Claude plugin. Ask Claude Code, Cowork, Cursor or VS Code to go through your inbox: it ranks your mail P1 to P4, labels it, reviews what needs review and saves reply drafts in Outlook. It never sends mail. Without a TypeSafe key it ranks with built-in rules, and the assistant judges priority and which messages need a reply from their previews.
- **Outlook add-in.** A task pane for Microsoft 365 work and school accounts that ranks your latest messages and lets you apply categories.

JevMail runs on your computer and has no server of its own: the publisher sees none of your mail ([privacy policy](docs/privacy.md)).

## Install the AI assistant plugin

Needs Node.js 22 or later and a Microsoft 365 work or school account or an Outlook.com account.

Claude Code:

```
/plugin marketplace add Koh-Henry/JevMail
/plugin install jevmail@jevmail
```

Other MCP clients (Cursor, VS Code, Claude Desktop):

```json
{ "mcpServers": { "jevmail": { "command": "npx", "args": ["-y", "jevmail@0.1.0"] } } }
```

On Windows, if your app can't start `npx`, use `"command": "cmd", "args": ["/c", "npx", "-y", "jevmail@0.1.0"]`.

Setup for each client, sign-in, adding a TypeSafe key and notes for IT admins are in the [user guide](docs/user-guide.md).

## Documentation

- [User guide](docs/user-guide.md)
- [Privacy policy](docs/privacy.md)
- [Architecture](docs/architecture.md)
- [Decision records](docs/adr/)
- [How Jev is used](docs/jev.md)

## Development

Needs Node.js 24 (see `.nvmrc`).

```
npm install
npm run dev        # Outlook add-in and API with hot reload
npm run mcp:dev    # run the MCP server from source (stdio)
npm run build:mcp  # build the npm package into dist/mcp
npm run smoke:mcp  # pack the built package and call it over stdio
npm run check      # lint, typecheck, tests and version checks
```

Set `JEVMAIL_DEMO=true` to run the MCP server on sample mail with no sign-in.

### Continuous integration

`main` only changes through a pull request. A pull request can merge once the **CI result** check and both **CodeQL** analyses pass. **CI result** passes when every CI job passes:

| Job | What it checks |
|-----|----------------|
| `check` | npm registry signatures, `npm run check`, and the add-in build |
| `mcp-package` | builds the npm package and smoke-tests it on Windows, macOS and Linux with Node 22 and 24 |
| Docker image | builds the image, starts it with placeholder settings, and waits for its health check and the add-in page |
| Outlook manifest | builds the production manifest for a placeholder origin and runs Microsoft's validator on it |
| Dependency review | fails a pull request that adds a dependency with a known vulnerability (moderate or worse) |

CodeQL also scans the code and the workflows every week. Dependabot opens weekly pull requests for npm packages, GitHub Actions and the Node base image. Minor and patch updates come grouped, and only releases at least 7 days old are proposed. Security fixes come as soon as an advisory is published.

### Releasing the MCP package

1. Make sure the `NPM_TOKEN` repository secret exists, `JEVMAIL_PUBLIC_CLIENT_ID` is filled in with the Entra app's client ID, and the versions agree (`npm run check:versions`).
2. Push a tag named `mcp-v<version>`, for example `mcp-v0.1.0`.

The release stops before publishing if a runtime dependency has a high or critical advisory (`npm audit --omit=dev --audit-level=high`).

The release workflow publishes to npm first and then to the MCP Registry (the registry requires that order). If the registry step fails after npm succeeded, don't re-run the whole workflow: it would fail at `npm publish` because that version already exists. Publish to the registry by hand with `mcp-publisher` instead.

## License

Apache-2.0.
