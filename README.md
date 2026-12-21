<p align="center">
  <img src="assets/sentinel-mark.svg" width="88" alt="">
</p>

<h1 align="center">Sentinel Fusion</h1>

<p align="center">
  <b>Your notes, your code and your ideas, in one map.</b><br>
  Linked notes, a canvas and a live map of your project. All on your own computer.
</p>

<p align="center">
  <a href="https://github.com/WidDromo/sentinel-fusion/releases/latest"><b>Download for Windows</b></a> ·
  <a href="#install">Install</a> ·
  <a href="docs/PLUGINS.md">Build a plugin</a> ·
  <a href="README.es.md">Español</a>
</p>

<p align="center">
  <img src="docs/screenshots/notes.png" alt="Sentinel Fusion note editor with links, tasks, a table and a links panel" width="900">
</p>

---

### Private.
Your notes and code never leave your computer. No account, no cloud, no telemetry.

### Connected to your code.
Type `[[` to link a note to another note or to a file in your project. Sentinel indexes your code and tells you when the code a note describes has changed.

### Built to last.
Notes are Markdown and canvases use the open `.canvas` format. Sync both ways with an Obsidian vault, and take your files with you whenever you want.

---

## Write and link

Markdown with a source, split or reading view. `[[Links]]` with autocomplete, backlinks and unlinked mentions, an outline, `#tags`, bookmarks, daily notes and templates. Tasks you tick with one click, tables, callouts, properties and pasted images. Notes save on their own, and if a note changed somewhere else, Sentinel warns you instead of overwriting it.

## Think on a board

<img src="docs/screenshots/canvas.png" alt="Canvas with text cards, a note, a code file and arrows" width="900">

Text cards, notes, code files and web links, joined with arrows and grouped by color. Works with Obsidian `.canvas` files: import and export them as they are.

## See your whole project

<img src="docs/screenshots/graph.png" alt="Project graph of folders, files and notes" width="900">

A graph of folders, files, functions and notes. Pick a file and see what else depends on it before you change it. Works with JavaScript, TypeScript, Python, Luau (Roblox) and more.

## Find anything

<img src="docs/screenshots/palette.png" alt="Command palette with fuzzy search" width="900">

`Ctrl K` opens a palette with fuzzy search: `>` for commands, `@` for functions, `#` for notes, `/` for files and `!` for signals. Signals show which code reads and which code writes each attribute, event or global.

## On your phone

<img src="docs/screenshots/mobile.png" alt="Sentinel Fusion on a phone" width="260" align="right">

Turn on phone access in Settings, open the address it shows on your phone and enter the 6-digit code. Read and edit your notes and canvases over the same Wi-Fi, without going through the internet. Each code works once, and a phone can't change settings or install anything.

<br clear="right">

## Make it yours with plugins

A plugin is a folder with a `manifest.json` and a `main.js`. Plugins can add commands to the palette and text to the status bar, change how notes render and react to events. A sample plugin that collects open tasks is included. [Build your own →](docs/PLUGINS.md)

## For AI coding agents

Claude Code, Codex and other agents can use the same index over MCP or the command line. They read only the function they need, share the project's notes and check your rules before they change anything.

---

## Install

1. Download `Sentinel-Fusion-Setup-<version>.exe` from the [latest release](https://github.com/WidDromo/sentinel-fusion/releases/latest).
2. Open it and follow the setup wizard. You can choose where to install it.
3. Windows may say "Windows protected your PC", because the installer isn't code-signed yet. Click **More info → Run anyway**. You can check the file against the SHA-256 hash published with each release.

Rather not install anything? Use `Sentinel-Fusion-Portable-<version>.exe`.

**Requirements:** 64-bit Windows 10 or 11. For phone access, your PC and phone must be on the same network.

**Languages:** the interface comes in English and Spanish. Change it in Settings → Experience → Language. Notes, canvases and code can be in any language.

## Run from source

```powershell
git clone https://github.com/WidDromo/sentinel-fusion.git
cd sentinel-fusion
npm install
npm start          # browser interface at http://127.0.0.1:<port>
npm run desktop    # desktop app
npm test           # tests
npm run build:win  # installer and portable build in dist/
```

Requires Node.js 22 or later.

## What it doesn't do yet

- There's no native iOS or Android app. Phone access works in the browser, on the same network as your PC.
- The editor shows the source and the preview side by side. It doesn't format text as you type yet.
- Obsidian plugins don't run as they are, because the plugin API is different.
- Windows is the only packaged build so far. The code runs on macOS and Linux with `npm start`, but there's no installer for them yet.

## Security

Sentinel listens only on `127.0.0.1`. Phone access is off by default and needs a one-time code. Sentinel doesn't index `.env` files or private keys. To report a security problem, see [SECURITY.md](SECURITY.md).

## Contributing

Ideas, bug reports and improvements are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). Sentinel Fusion is not affiliated with Obsidian or Roblox.
