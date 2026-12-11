# Security policy

## Reporting a vulnerability

Please report security problems privately, not in a public issue:
open the repository's **Security** tab and choose **Report a vulnerability**.
That creates a private advisory that only the maintainer can see.

Include what you found, how to reproduce it, and which part is affected: the
`jevmail` npm package and Claude plugin, the Outlook add-in, or the API.

Once a fix is released, the advisory is published with credit to you, unless
you'd rather stay anonymous.

## Supported versions

Fixes go into the latest release of the `jevmail` npm package and into `main`.
Older versions don't get fixes.

## Scope

Particularly in scope:

- anything that would let JevMail send mail, or address a reply draft to anyone
  other than the original sender or their Reply-To address;
- mail content escaping its untrusted-content wrapper and steering the assistant;
- the TypeSafe API key or Microsoft tokens leaking into tool output, logs or
  files outside JevMail's encrypted storage.
