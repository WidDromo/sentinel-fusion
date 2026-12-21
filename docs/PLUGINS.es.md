# Plugins de Sentinel Fusion

Un plugin es una carpeta con tres archivos:

```
mi-plugin/
  manifest.json   obligatorio
  main.js         obligatorio
  styles.css      opcional
```

`manifest.json`:

```json
{ "id": "mi-plugin", "name": "Mi plugin", "version": "1.0.0", "author": "Tu nombre", "description": "Qué hace" }
```

El `id` usa minúsculas, números y guiones, y debe coincidir con el nombre de la carpeta.

`main.js`:

```js
Sentinel.registerPlugin({
  id: 'mi-plugin',
  onload(api) {
    api.addCommand({ id: 'hola', name: 'Decir hola', callback: () => api.notice('Hola') });
  },
  onunload() {}
});
```

## Instalar

Ajustes → Plugins → escribe o elige la carpeta → **Instalar**, y actívalo con el interruptor.
Sentinel copia solo `manifest.json`, `main.js` y `styles.css` a `<datos de Sentinel>/plugins/<id>/`.
Un plugin desactivado no se carga ni se sirve.

## API

| Función | Qué hace |
|---|---|
| `api.addCommand({ id, name, callback })` | Añade un comando a la paleta (Ctrl+K). |
| `api.addStatusItem(texto)` | Texto en la barra inferior. Devuelve `{ set(texto), remove() }`. |
| `api.registerMarkdownPostProcessor(fn)` | `fn(elemento, nota)` tras renderizar la vista previa de una nota. |
| `api.on(evento, fn)` | Eventos: `note-open`, `note-save`, `view`, `refresh`. |
| `api.notice(texto)` | Aviso breve. |
| `api.notes.list()` / `create(texto)` / `update(id, texto)` / `open(id)` / `active()` | Notas del proyecto activo. `update` respeta la versión: si la nota cambió, falla en vez de pisarla. |
| `api.files.list()` / `read(archivo, { symbol })` / `open(archivo, línea)` | Archivos indexados (solo lectura). |
| `api.editor.insert(texto)` / `renderMarkdown(texto)` | Editor de notas. |
| `api.addSettings(título, fn(elemento))` | Sección propia en Ajustes → Plugins. |

## Seguridad

Un plugin corre dentro de la interfaz de Sentinel con los mismos permisos que ella: puede leer y cambiar
notas y leer archivos indexados. No puede cargar scripts de internet (la política de seguridad solo permite
scripts servidos por Sentinel) ni usar las funciones de escritorio de añadir carpetas. Aun así, activa
solo plugins que entiendas o de alguien en quien confíes.

Los plugins de Obsidian no funcionan tal cual: su API es distinta. Muchos se pueden portar cambiando las
llamadas a la API por las de esta tabla.
