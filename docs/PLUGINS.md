# Sentinel Fusion plugins

[Español](PLUGINS.es.md)

A plugin is a folder with up to three files:

```
my-plugin/
  manifest.json   required
  main.js         required
  styles.css      optional
```

`manifest.json`:

```json
{ "id": "my-plugin", "name": "My plugin", "version": "1.0.0", "author": "Your name", "description": "What it does" }
```

The `id` uses lowercase letters, numbers and hyphens, and must match the folder name.

`main.js`:

```js
Sentinel.registerPlugin({
  id: 'my-plugin',
  onload(api) {
    api.addCommand({ id: 'hello', name: 'Say hello', callback: () => api.notice('Hello') });
  },
  onunload() {}
});
```

## Install a plugin

In Settings, go to Plugins, type or pick the folder, click **Instalar** (Install) and turn the plugin on with its switch.
Sentinel copies only `manifest.json`, `main.js` and `styles.css` to `<Sentinel data>/plugins/<id>/`.
A plugin that is turned off is neither loaded nor served.

## API

| Function | What it does |
|---|---|
| `api.addCommand({ id, name, callback })` | Adds a command to the palette (Ctrl+K). |
| `api.addStatusItem(text)` | Adds text to the status bar. Returns `{ set(text), remove() }`. |
| `api.registerMarkdownPostProcessor(fn)` | Calls `fn(element, note)` after a note's preview renders. |
| `api.on(event, fn)` | Events: `note-open`, `note-save`, `view`, `refresh`. |
| `api.notice(text)` | Shows a short message. |
| `api.notes.list()` / `create(text)` / `update(id, text)` / `open(id)` / `active()` | Notes in the active project. `update` checks the version: if the note changed, it fails instead of overwriting it. |
| `api.files.list()` / `read(file, { symbol })` / `open(file, line)` | Indexed files (read only). |
| `api.editor.insert(text)` / `renderMarkdown(text)` | The note editor. |
| `api.addSettings(title, fn(element))` | Adds the plugin's own section to the Plugins settings. |

## Security

A plugin runs inside Sentinel's interface with the same permissions as the interface: it can read and change
notes and read indexed files. It can't load scripts from the internet, because the content security policy only
allows scripts that Sentinel serves, and it can't use the desktop functions that add folders. Even so, only turn
on plugins you understand or that come from someone you trust.

Obsidian plugins don't run as they are, because their API is different. Many can be ported by swapping their
API calls for the ones in this table.

The sample plugin is in [`examples/plugins/tareas-pendientes`](../examples/plugins/tareas-pendientes).
