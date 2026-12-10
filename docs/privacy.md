# JevMail privacy policy

**Effective date:** 2026-12-09

## Who this covers

This policy covers the JevMail MCP server (the `jevmail` npm package), the JevMail Claude plugin, and the JevMail Outlook add-in and its API as published in this repository. "JevMail" means that software. "The publisher" means the project owner who publishes it.

## Data the publisher collects

None. The publisher runs no servers that receive your mail, sign-in tokens, TypeSafe key or settings, and JevMail has no telemetry or analytics. JevMail itself sends nothing to the publisher.

## How JevMail uses your data

JevMail runs on your computer. When you ask your AI assistant to work on your inbox, JevMail:

- reads your latest Inbox messages (headers and previews) and Sent Items conversation IDs and times from Microsoft Graph, to rank mail and detect which messages you have already replied to;
- returns the ranked list (subject, sender name and address, labels, and previews when it ranks by its own rules) to your AI assistant;
- returns a message's full text, recipients or an attachment to your AI assistant only when the assistant asks for that message or attachment;
- if you have added a TypeSafe key, sends a minimized summary of each message to TypeSafe so Jev can rank it;
- changes your mailbox only when you tell your assistant to: it sets Outlook categories (and, if you turn that setting on, the follow-up flag on P1 messages), and saves reply drafts in your Drafts folder. It never sends mail.

The summary sent to TypeSafe contains the subject, preview, sender display name, whether the sender is internal, external or a VIP, whether you are on To or CC, the sender-marked importance, whether there are attachments, and times. It never contains email addresses, message IDs or full message bodies.

## Where data is stored

On your computer only. JevMail keeps your Microsoft sign-in tokens and, if you choose, your TypeSafe key in your computer's secure storage (Windows DPAPI, macOS Keychain, Linux libsecret), in the data folder listed below. If secure storage isn't available, tokens stay in memory for the session and are never written unencrypted. JevMail doesn't store your mail. Its logs go to your terminal's error output and contain counts, durations, status codes and model versions, never mail text or addresses.

## Third parties

- **Microsoft.** You sign in with Microsoft, and JevMail reads and changes your mailbox through Microsoft Graph with the permissions you approve (`Mail.ReadWrite`, `User.Read`, `offline_access`, and `MailboxSettings.ReadWrite` only if you set up category colors). Microsoft's privacy statement applies.
- **TypeSafe.** Only if you add your own TypeSafe API key, JevMail sends the minimized summary above to TypeSafe, using your key. Without a key, nothing goes to TypeSafe. TypeSafe's terms and privacy policy apply.
- **Your AI assistant's provider.** Whatever JevMail returns to your AI assistant (the ranked list, and message text or attachments you ask it to read) is processed by that assistant and its provider (for example Anthropic for Claude, or the provider behind Cursor or VS Code), under their terms. Check your assistant's data settings.

JevMail doesn't sell your data or share it with anyone else.

## Retention

The publisher keeps nothing. On your computer, JevMail keeps your sign-in and optional key until you remove them:

- `npx jevmail sign-out` clears the Microsoft sign-in.
- `npx jevmail clear-key` removes the stored TypeSafe key.
- Deleting the data folder removes everything JevMail stored:

| System | Data folder |
| --- | --- |
| Windows | `%LOCALAPPDATA%\JevMail` |
| macOS | `~/Library/Application Support/JevMail` |
| Linux | `$XDG_STATE_HOME/jevmail`, or `~/.local/state/jevmail` |

If you set `JEVMAIL_DATA_DIR`, that folder is used instead. You can also remove JevMail's access in your Microsoft account's app permissions. Your AI assistant and TypeSafe keep data under their own policies.

## Changes to this policy

Changes are made in this file in the JevMail repository, with the date at the top updated. The version history shows what changed.

## Contact

Open an issue at <https://github.com/Koh-Henry/JevMail/issues>. Don't include mail content or keys in an issue.
