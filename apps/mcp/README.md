# JevMail

JevMail triages your Outlook inbox from Claude and other AI assistants. It ranks your mail with Jev from TypeSafe AI, or with built-in rules when you have no key. It reads mail, files it under categories and drafts replies. It never sends anything.

## Install

Claude Code:

```
/plugin marketplace add Koh-Henry/JevMail
/plugin install jevmail@jevmail
```

Other MCP clients:

```json
{ "mcpServers": { "jevmail": { "command": "npx", "args": ["-y", "jevmail@0.1.0"] } } }
```

Needs Node.js 22 or later.

## More

- [User guide](https://github.com/Koh-Henry/JevMail/blob/main/docs/user-guide.md)
- [Privacy](https://github.com/Koh-Henry/JevMail/blob/main/docs/privacy.md)

Licensed under Apache-2.0.
