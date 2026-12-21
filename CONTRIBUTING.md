# Contributing to Sentinel Fusion

Thanks for wanting to help.

## Before you start

- To report a bug, open an issue with the steps to reproduce it, what you expected and what happened. Include your Windows version and your Sentinel version.
- For a big idea, open an issue first so we can talk it through before you write code.

## Development

```powershell
npm install
npm start        # local server and interface
npm run check    # syntax check
npm test         # tests
```

## Project rules

- **Local first.** Nothing leaves the computer unless the user asks for it. No telemetry.
- **No runtime dependencies.** The interface is plain JavaScript with no framework, and the engine uses only Node.
- **Don't copy third-party code** unless its license is compatible with MIT, and credit the source.
- **Tests.** Every change in behavior comes with a test in `tests/`.
- **Content Security Policy.** The interface can't use `style="…"` attributes or inline scripts. Set styles from JavaScript (`el.style.x = …`) or use classes.
- **Honesty.** Don't present a prototype as a finished feature.

## Plugins

If you want to extend Sentinel, you may not need to touch the core. See [docs/PLUGINS.md](docs/PLUGINS.md).
