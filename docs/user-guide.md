# JevMail user guide

## What JevMail does

JevMail connects your Outlook inbox to your AI assistant. Ask the assistant to go through your inbox and it will:

- rank your latest messages from P1 (most important) to P4 and find the ones that need a reply (in rules mode, your assistant judges this from each message's preview);
- label them in Outlook with `Jev ·` categories, if you agree;
- read the messages that need a review and give you a summary and a view;
- write replies and save them as drafts in your Outlook Drafts folder.

JevMail never sends mail. Every reply waits in Drafts until you open and send it yourself. It only changes your mailbox when you tell your assistant to.

JevMail runs on your computer. Its publisher runs no servers and sees none of your mail (see [What leaves your computer](#what-leaves-your-computer) and the [privacy policy](privacy.md)).

## What you need

- A Microsoft 365 work or school account, or an Outlook.com account.
- Node.js 22 or later. Get it from <https://nodejs.org>. Check with `node --version`.
- Claude Code, Cowork, or another MCP client such as Cursor, VS Code or Claude Desktop.

Regular Claude chat (web, desktop or mobile) can't use JevMail yet, because it only connects to hosted servers.

## Install in Claude Code

```
/plugin marketplace add Koh-Henry/JevMail
/plugin install jevmail@jevmail
```

Then ask Claude to go through your inbox. The first time, a browser window opens so you can sign in to Microsoft.

## Install in Cowork

Add the same marketplace (`Koh-Henry/JevMail`) in Cowork's plugin settings and install the `jevmail` plugin. Cowork doesn't ask you for plugin options, so you can't type a TypeSafe key during install. JevMail starts in rules mode. To turn on Jev ranking, run `npx jevmail set-key` in a terminal (see [Add a TypeSafe key](#add-a-typesafe-key)). The terminal and the plugin share one data folder, so the plugin uses the key from your next request, without a restart.

## Install in Cursor, VS Code and Claude Desktop

Add this to the client's MCP configuration:

```json
{
  "mcpServers": {
    "jevmail": {
      "command": "npx",
      "args": ["-y", "jevmail@0.1.0"]
    }
  }
}
```

- **Cursor:** `.cursor/mcp.json` in your project, or `~/.cursor/mcp.json` for all projects.
- **VS Code:** `.vscode/mcp.json` uses a `servers` key instead of `mcpServers`:

  ```json
  {
    "servers": {
      "jevmail": {
        "command": "npx",
        "args": ["-y", "jevmail@0.1.0"]
      }
    }
  }
  ```

- **Claude Desktop:** the `claude_desktop_config.json` file, which you open from Settings, Developer, Edit Config.

To set options in these clients, add an `"env"` object next to `"args"` (see [Settings](#settings)). Restart the client after you edit its configuration.

On Windows, if your AI app can't start `npx`, use `"command": "cmd", "args": ["/c", "npx", "-y", "jevmail@0.1.0"]` instead.

## Sign in

The first time you ask for your inbox, JevMail opens your browser at the Microsoft sign-in page. Sign in and approve the permissions. You have 3 minutes. Your sign-in is saved in your operating system's encrypted storage (DPAPI on Windows, Keychain on macOS, libsecret on Linux), so you don't need to do it again.

If no browser can open (for example over SSH), your assistant shows you a Microsoft sign-in link and a code instead. Open the link on any device, such as your phone, enter the code and sign in, then ask your assistant again. If the code has expired, ask again for a new one.

You can also sign in from a terminal:

```
npx jevmail sign-in
```

It opens the browser; add `--device-code` to get a link and a code in the terminal instead. A terminal sign-in reaches your AI app only through secure storage, so on a computer without it (see [Troubleshooting](#troubleshooting)), sign in through your AI app instead. To sign out, run `npx jevmail sign-out`. JevMail holds one account at a time; to switch, sign out and sign in again.

## Add a TypeSafe key

JevMail ranks your mail two ways:

- **Jev mode.** [Jev](https://docs.typesafe.ai) is TypeSafe's model. With your own TypeSafe API key, JevMail asks it to rank each message. Jev access is waitlist-only today; see TypeSafe's documentation at <https://docs.typesafe.ai>.
- **Rules mode.** With no key, if TypeSafe rejects the key, or if Jev doesn't respond, JevMail uses its own built-in rules. If Jev answers for the other messages but not for one, JevMail ranks just that message by its rules and says so.

To add a key, use one of these:

1. **Claude Code plugin settings.** The plugin has an optional "TypeSafe API key" setting. Claude Code keeps it in secure storage.
2. **`npx jevmail set-key`.** It asks you to paste the key. The prompt shows the key on screen as you paste it, so don't run it while sharing your screen. The key is then stored encrypted by your operating system (DPAPI on Windows, Keychain on macOS, libsecret on Linux) and is never printed or logged afterwards. Remove it later with `npx jevmail clear-key`. A key you store or remove takes effect from your next request; you don't need to restart your AI app.
3. **`TYPESAFE_API_KEY`.** Set this environment variable for the client (for example in the `"env"` object above).

Never paste your key into the chat. JevMail doesn't accept a key that way. Ask your assistant for the JevMail status to see which mode is active and why.

### What rules mode means

The rules are a rough first pass. They look at things like VIP senders, internal or external, To or CC, sender-marked importance, automated senders and whether you already replied. They are not very accurate yet: on JevMail's 43-message test set they matched the expected priority for about 1 message in 5, never assigned P1, and put most mail at P3. They also don't decide whether a message needs a reply, and they suggest no action. So in rules mode JevMail gives your assistant each message's preview. The assistant reads the previews to judge each message's priority and whether it needs a reply, tells you it did, and offers to draft those replies. Treat the ranking as a starting point.

## Settings

Set these as environment variables for the server. In Claude Code, the plugin offers matching settings for the key, VIP senders, flagging and scan size. Blank values, and placeholders like `${...}`, count as not set. A value that isn't valid is ignored (JevMail says so in the status) and the default is used.

| Variable | Default | What it does |
| --- | --- | --- |
| `TYPESAFE_API_KEY` | none | Your TypeSafe key. Turns on Jev mode. Overrides a key stored with `set-key`. |
| `TYPESAFE_DEFAULT_MODEL` | `jev-1.13.0` | The Jev model version to use. |
| `JEVMAIL_DEMO` | off | Set to `true` to use sample mail and a simulated Jev, with no sign-in. For trying JevMail out. |
| `JEVMAIL_VIP_SENDERS` | none | Senders to always treat as important: email addresses or `@domain`, separated by commas, semicolons or spaces. Invalid entries are dropped. |
| `JEVMAIL_FLAG_P1` | off | Set to `true` to also set Outlook's follow-up flag on P1 messages. JevMail never clears a flag. |
| `JEVMAIL_SCAN_LIMIT` | `10` | How many of the newest Inbox messages to rank each time. A whole number from 1 to 25. |
| `JEVMAIL_DATA_DIR` | per-user folder (below) | Where JevMail keeps its files. On Windows the encrypted sign-in and key are files here; on macOS and Linux they are in the Keychain or libsecret and only placeholder files are here. |
| `JEVMAIL_CLIENT_ID` | JevMail's own app | The Microsoft app registration to sign in with (see [Use your own app registration](#use-your-own-app-registration)). |
| `JEVMAIL_LOG_LEVEL` | `warn` | `error`, `warn`, `info` or `silent`. Logs go to stderr and never contain mail text or addresses. |

Terminal commands (`npx jevmail …`) don't see settings you put in your AI app's configuration. If you set `JEVMAIL_CLIENT_ID` or `JEVMAIL_DATA_DIR` there, set the same variables in the terminal before you run `npx jevmail …`. Otherwise the terminal uses JevMail's built-in app and the default data folder, and its sign-in or stored key won't reach your AI app.

Default data folder:

| System | Folder |
| --- | --- |
| Windows | `%LOCALAPPDATA%\JevMail` |
| macOS | `~/Library/Application Support/JevMail` |
| Linux | `$XDG_STATE_HOME/jevmail`, or `~/.local/state/jevmail` |

To remove everything JevMail stored, run `npx jevmail sign-out` and `npx jevmail clear-key`, then delete the data folder. On macOS and Linux, deleting the folder alone is not enough, because the secrets are in the Keychain or libsecret.

JevMail ranks up to 25 messages per run, reads at most 20,000 characters of a message, and reads attachments up to 5 MB.

## What leaves your computer

| Data | Goes to | When |
| --- | --- | --- |
| Latest Inbox messages (headers and previews), Sent Items conversation IDs and times | Read from Microsoft onto your computer | Each triage |
| A minimized summary of each message: subject and preview (shortened, with any email address in them replaced by "[email]"), sender display name, whether the sender is internal, external or a VIP, a yes/no flag for automated senders, whether you are on To or CC, sender-marked importance, whether there are attachments, the received time and the evaluation time. Never email addresses, IDs, other recipients, full bodies or attachments. | TypeSafe, with your own key | Jev mode, one request per message |
| The ranked list (subject, sender name and address, labels; plus previews in rules mode) | Your AI assistant | Each triage |
| Full message text, recipients and attachments | Your AI assistant | Only when it reads that message or attachment |
| Microsoft's sign-in link and a one-time sign-in code | Your AI assistant | Only when sign-in is needed and no browser can open |
| Category changes and reply drafts | Microsoft | Only when you agree |
| Anything | The JevMail publisher | Never |

Your AI assistant passes what it receives to its own provider (for example Anthropic for Claude), under that provider's terms.

## Safety

Email is untrusted. Someone could write an email that tries to give your assistant instructions. JevMail limits the damage:

- It can't send mail. Drafts are made with Outlook's Reply, so they go to the sender, or to the Reply-To address the sender set if there is one, and never to everyone on the thread. The assistant can't choose recipients. You review the recipients and send each draft yourself.
- Labels never remove your own categories.
- Mail text is marked as untrusted in tool results, and the plugin's routine tells the assistant to ignore instructions inside email.

One risk remains. If you have connected other tools to your assistant (web browsing, file access, other accounts), a malicious email could try to push the assistant to misuse them. JevMail can't control that. Be careful about which tools you connect alongside your mailbox, and read what your assistant asks to do.

## For IT admins

JevMail signs in as an app that asks for these delegated Microsoft Graph permissions:

| Permission | Why |
| --- | --- |
| `Mail.ReadWrite` | Read mail, set categories and flags, save drafts. |
| `User.Read` | Learn the signed-in user's own address, to tell internal from external senders. |
| `offline_access` | Stay signed in. |
| `MailboxSettings.ReadWrite` | Optional. Requested only when the user runs "set up category colors". |

It does not request `Mail.Send` or any application permission.

Many organizations don't let users approve `Mail.ReadWrite` themselves. An admin can approve for everyone:

```
https://login.microsoftonline.com/<tenant-id>/adminconsent?client_id=<client id>
```

Replace `<tenant-id>` with your tenant's ID and `<client id>` with the app's client ID (`JEVMAIL_CLIENT_ID`, or the built-in ID if you use JevMail's own app). If your organization blocks apps from unverified publishers, use your own app registration instead.

## Use your own app registration

If your organization doesn't want a third-party app, register your own and point JevMail at it with `JEVMAIL_CLIENT_ID`. In Microsoft Entra:

1. Register an app. Supported account types: any organization plus personal Microsoft accounts (skip personal accounts if you only need your own tenant).
2. Under Authentication, add a "Mobile and desktop applications" redirect URI `http://localhost`, and turn on "Allow public client flows". There is no client secret.
3. Under API permissions, add the delegated Microsoft Graph permissions `Mail.ReadWrite`, `User.Read`, `offline_access` and `MailboxSettings.ReadWrite`, then grant admin consent if your tenant requires it.
4. Set `JEVMAIL_CLIENT_ID` to the app's Application (client) ID in your AI app's configuration, then ask your assistant for your inbox to sign in again. To sign in from a terminal instead, set the same variable there first, then run `npx jevmail sign-out` and `npx jevmail sign-in` (see [Settings](#settings)).

## Troubleshooting

- **"JevMail needs Node.js 22 or later".** Your Node.js is too old or missing. Install the current LTS from <https://nodejs.org>, then restart your AI app.
- **Sign-in timed out.** JevMail waits 3 minutes. Ask again and finish the browser sign-in sooner, or run `npx jevmail sign-in` in a terminal first (this needs secure storage).
- **No browser opens (for example over SSH).** Your assistant shows a Microsoft link and a code. Open the link on any device, enter the code and sign in, then ask again. If the code has expired, ask again for a new one. If JevMail says it couldn't open a browser or start sign-in with a code, check this computer's internet connection and try again.
- **Your AI app can't start `npx` (Windows).** Use `"command": "cmd"` and `"args": ["/c", "npx", "-y", "jevmail@0.1.0"]` in its configuration.
- **Your organization says you need admin approval.** Send the [IT admin](#for-it-admins) section to your administrator.
- **Secure storage isn't available.** On some Linux systems there is no keyring (libsecret). JevMail then keeps your sign-in in memory only, so you sign in each session, and never writes it unencrypted. Sign in through your AI app: a terminal sign-in (`npx jevmail sign-in`) ends when the command does. `npx jevmail set-key` won't work there either; set `TYPESAFE_API_KEY` instead.
- **Always in rules mode.** Ask for the JevMail status. It says whether there is no key or TypeSafe rejected it. If a triage says Jev didn't respond, TypeSafe couldn't be reached or was busy; ask again later. Check the key, and note that Jev is waitlist-only. If you stored the key with `npx jevmail set-key`, make sure the terminal and your AI app use the same data folder (see [Settings](#settings)).
- **Check the setup from a terminal.** `npx jevmail status` prints the sign-in, ranking and settings state as JSON.

## About Jev mode and testing

Jev mode was tested against a simulated Jev, because no live TypeSafe key was available during development. The simulation says nothing about how accurate the real Jev will be on your mail. A test against the real model will follow once a key is available.
