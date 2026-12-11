# JevMail privacy policy

**Effective date:** 2026-12-11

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

The summary sent to TypeSafe contains exactly these fields: the subject and the message preview, the sender's display name (left out if it contains an email address), whether the sender is internal, external or a VIP, whether the sender looks like an automated address (a yes/no flag worked out from the address, not the address itself), whether you are on To or CC, the sender-marked importance, whether there are attachments, the time the message was received, and the time of the evaluation. The subject and preview are shortened (to 250 and 255 characters), control characters are replaced with spaces, and any email address inside them is replaced with "[email]". It never contains email addresses, message or conversation IDs, other recipients, full message bodies or attachments.

## Where data is stored

On your computer only. JevMail keeps your Microsoft sign-in tokens and, if you choose, your TypeSafe key encrypted by your operating system. On Windows they are DPAPI-encrypted files in the data folder listed below. On macOS they are in the Keychain, and on Linux in libsecret (the Secret Service keyring); on those systems only placeholder files are kept in the data folder. If secure storage isn't available, tokens stay in memory for the session and are never written unencrypted. JevMail doesn't store your mail. Its logs go to your terminal's error output and contain counts, durations, status codes and model versions, never mail text or addresses.

## Third parties

- **Microsoft.** You sign in with Microsoft, and JevMail reads and changes your mailbox through Microsoft Graph with the permissions you approve (`Mail.ReadWrite`, `User.Read`, `offline_access`, and `MailboxSettings.ReadWrite` only if you set up category colors). Microsoft's privacy statement applies.
- **TypeSafe.** Only if you add your own TypeSafe API key, JevMail sends the minimized summary above to TypeSafe, using your key. Without a key, nothing goes to TypeSafe. TypeSafe's terms and privacy policy apply.
- **Your AI assistant's provider.** Whatever JevMail returns to your AI assistant (the ranked list, message text or attachments you ask it to read, and Microsoft's sign-in link and code when no browser can open for sign-in) is processed by that assistant and its provider (for example Anthropic for Claude, or the provider behind Cursor or VS Code), under their terms. Check your assistant's data settings.

JevMail doesn't sell your data or share it with anyone else.

## Retention

The publisher keeps nothing. On your computer, JevMail keeps your sign-in and optional key until you remove them:

- `npx jevmail sign-out` clears the Microsoft sign-in.
- `npx jevmail clear-key` removes the stored TypeSafe key.
- Deleting the data folder then removes the remaining files. On macOS and Linux the secrets live in the Keychain or libsecret, so deleting the folder alone is not enough: run `sign-out` and `clear-key` first.

Data folder per system:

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
