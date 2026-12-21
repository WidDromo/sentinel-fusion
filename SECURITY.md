# Security

If you find a vulnerability, **please don't open a public issue**. Use
[Report a vulnerability](../../security/advisories/new) on this repository's Security tab instead.

## What Sentinel protects

- The local server listens only on `127.0.0.1`, checks the `Host` and `Origin` headers and accepts only JSON.
- The interface has a strict content security policy: it runs only scripts that Sentinel serves, with no inline code.
- Phone access is off by default. When it's on, it asks for a 6-digit code that works once. After 5 wrong attempts it blocks for a minute and changes the code. A phone can use only a limited set of actions.
- The indexer skips `.env` files, private keys and credential files.
- Plugins load only after the user turns them on, and the app explains what they can read.

## Known limits

- Phone access uses unencrypted HTTP inside your local network. Use it only on networks you trust.
- The Windows installer isn't code-signed yet.
