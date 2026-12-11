# JevMail

JevMail triages your Outlook inbox from Claude and other AI assistants. It ranks your mail with Jev from TypeSafe AI, or with built-in rules when you have no TypeSafe key. It reads mail, labels it with Outlook categories, and saves reply drafts. It never sends anything.

JevMail runs on your computer. Its publisher runs no servers and sees none of your mail.

## Install

You need Node.js 22 or later, and a Microsoft 365 work or school account or an Outlook.com account.

Claude Code:

```
/plugin marketplace add Koh-Henry/JevMail
/plugin install jevmail@jevmail
```

Cursor, VS Code, Claude Desktop and other MCP clients:

```json
{ "mcpServers": { "jevmail": { "command": "npx", "args": ["-y", "jevmail@0.1.0"] } } }
```

(VS Code uses a `servers` key in `.vscode/mcp.json` instead of `mcpServers`. On Windows, if your app can't start `npx`, use `"command": "cmd", "args": ["/c", "npx", "-y", "jevmail@0.1.0"]`.)

The first time you ask for your inbox, a browser window opens for Microsoft sign-in. On a machine with no browser (for example over SSH), your assistant shows a Microsoft sign-in link and a code instead: open the link on any device, enter the code, then ask again.

## Tools

| Tool | What it does |
| --- | --- |
| `triage_inbox` | Ranks your latest Inbox messages P1 to P4. Changes nothing. |
| `read_message` | Returns one message's text, recipients and attachment list. |
| `read_attachment` | Returns one attachment of up to 5 MB. |
| `apply_labels` | Sets `Jev ·` categories on messages; keeps your own categories. |
| `create_reply_draft` | Saves a reply in your Drafts folder, with Outlook's Reply (to the sender, or their Reply-To address). |
| `set_up_categories` | Creates the colored `Jev ·` categories. |
| `jevmail_status` | Shows the account, ranking mode and settings. |

## Command line

```
npx jevmail sign-in [--device-code]   sign in to Microsoft
npx jevmail sign-out                  sign out
npx jevmail set-key                   store your TypeSafe key in OS-encrypted storage
npx jevmail clear-key                 remove the stored key
npx jevmail status                    show sign-in, ranking mode and settings
```

A key stored or removed here is used from your AI app's next request. A terminal sign-in reaches your AI app only through secure storage. Terminal commands don't see settings from your AI app's configuration: if you set `JEVMAIL_CLIENT_ID` or `JEVMAIL_DATA_DIR` there, set them in the terminal too.

## Settings

Environment variables: `TYPESAFE_API_KEY`, `TYPESAFE_DEFAULT_MODEL`, `JEVMAIL_DEMO`, `JEVMAIL_VIP_SENDERS`, `JEVMAIL_FLAG_P1`, `JEVMAIL_SCAN_LIMIT`, `JEVMAIL_DATA_DIR`, `JEVMAIL_CLIENT_ID`, `JEVMAIL_LOG_LEVEL`. Defaults and accepted values are in the [user guide](https://github.com/Koh-Henry/JevMail/blob/main/docs/user-guide.md#settings).

## More

- [User guide](https://github.com/Koh-Henry/JevMail/blob/main/docs/user-guide.md)
- [Privacy policy](https://github.com/Koh-Henry/JevMail/blob/main/docs/privacy.md)
- [Source and issues](https://github.com/Koh-Henry/JevMail)

Licensed under Apache-2.0.
