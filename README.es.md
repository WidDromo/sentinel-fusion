<p align="center">
  <img src="assets/sentinel-mark.svg" width="88" alt="">
</p>

<h1 align="center">Sentinel Fusion</h1>

<p align="center">
  <b>Tus notas, tu código y tus ideas, unidos en un solo mapa.</b><br>
  Notas con enlaces, canvas y un mapa vivo de tu proyecto. Todo en tu equipo.
</p>

<p align="center">
  <a href="https://github.com/WidDromo/sentinel-fusion/releases/latest"><b>Descargar para Windows</b></a> ·
  <a href="#instalar">Instalar</a> ·
  <a href="docs/PLUGINS.es.md">Crear un plugin</a> ·
  <a href="README.md">English</a>
</p>

<p align="center">
  <img src="docs/screenshots/notes.png" alt="Editor de notas de Sentinel Fusion con enlaces, tareas, tablas y panel de enlaces entrantes" width="900">
</p>

---

### Privado.
Tus notas y tu código no salen de tu equipo. Sin cuentas, sin nube, sin telemetría. Ni siquiera nosotros podemos leerlos.

### Conectado con tu código.
Escribe `[[` y enlaza una nota a otra nota o a un archivo de tu proyecto. Sentinel indexa tu código y te avisa cuando lo que describe una nota cambió.

### Hecho para durar.
Notas en Markdown y canvases en el formato abierto `.canvas`. Sincroniza con tu bóveda de Obsidian en las dos direcciones y llévate tus archivos cuando quieras.

---

## Escribe y enlaza

Markdown con vista dividida o de lectura. `[[enlaces]]` con autocompletado, enlaces entrantes y menciones sin enlazar, esquema de títulos, `#etiquetas`, marcadores, nota del día y plantillas. Tareas que se marcan con un clic, tablas, callouts, propiedades e imágenes pegadas. Se guarda solo, y si la nota cambió en otro lado te avisa en vez de pisarla.

## Piensa en un tablero

<img src="docs/screenshots/canvas.png" alt="Canvas con tarjetas de texto, una nota, un archivo de código y flechas" width="900">

Tarjetas de texto, notas, archivos de código y enlaces, unidas con flechas y agrupadas por color. Compatible con los `.canvas` de Obsidian: se importan y exportan tal cual.

## Ve tu proyecto entero

<img src="docs/screenshots/graph.png" alt="Grafo del proyecto con carpetas, archivos y notas" width="900">

Un grafo de carpetas, archivos, funciones y notas. Elige un archivo y mira qué se rompe si lo cambias. Funciona con JavaScript, TypeScript, Python, Luau (Roblox) y más.

## Encuentra cualquier cosa

<img src="docs/screenshots/palette.png" alt="Paleta de comandos con búsqueda difusa" width="900">

`Ctrl K` abre una paleta con búsqueda difusa: `>` comandos, `@` funciones, `#` notas, `/` archivos y `!` señales (quién lee y quién escribe cada atributo, evento o variable global).

## Desde el móvil

<img src="docs/screenshots/mobile.png" alt="Sentinel Fusion en un teléfono" width="260" align="right">

Activa **Ajustes → Móvil**, abre en el teléfono la dirección que aparece y escribe el código de 6 cifras. Lees y editas tus notas y canvases en la misma Wi-Fi, sin pasar por internet. Cada código sirve una vez, y desde el móvil no se pueden cambiar ajustes ni instalar nada.

<br clear="right">

## Hazlo tuyo con plugins

Un plugin es una carpeta con `manifest.json` y `main.js`. Puede añadir comandos a la paleta, texto a la barra de estado, retoques a la vista de notas y reaccionar a eventos. Incluye un plugin de ejemplo, «Open tasks» (tareas pendientes). [Guía para crear uno →](docs/PLUGINS.es.md)

## Para agentes de IA

Claude Code, Codex y otros agentes pueden usar el mismo índice por MCP o por la línea de comandos. Leen solo la función que necesitan, comparten la memoria del proyecto y comprueban reglas antes de tocar algo. Ver la vista **Agentes** dentro de la app.

---

## Instalar

1. Descarga `Sentinel-Fusion-Setup-<versión>.exe` desde la [última versión](https://github.com/WidDromo/sentinel-fusion/releases/latest).
2. Ábrelo y sigue el asistente. Puedes elegir la carpeta de instalación.
3. Windows puede mostrar «Windows protegió su PC», porque el instalador todavía no está firmado. Pulsa **Más información → Ejecutar de todas formas**. Puedes comprobar el archivo con el SHA-256 publicado en cada versión.

¿No quieres instalar nada? Usa `Sentinel-Fusion-Portable-<versión>.exe`.

**Idiomas:** la interfaz está en inglés y en español. Cámbiala en Ajustes → Experiencia → Idioma.

**Requisitos:** Windows 10 u 11 de 64 bits. Para el móvil, el PC y el teléfono en la misma red.

## Desde el código

```powershell
git clone https://github.com/WidDromo/sentinel-fusion.git
cd sentinel-fusion
npm install
npm start          # interfaz en el navegador: http://127.0.0.1:<puerto>
npm run desktop    # app de escritorio
npm test           # pruebas
npm run build:win  # instalador y versión portátil en dist/
```

Requiere Node.js 22 o superior.

## Lo que todavía no hace

- No hay app nativa para iOS o Android: el móvil funciona por el navegador, en la misma red que el PC.
- El editor muestra el texto y la vista previa lado a lado; todavía no da formato mientras escribes.
- Los plugins de Obsidian no funcionan tal cual: la API es distinta.
- Solo hay versión para Windows por ahora. El código corre en macOS y Linux con `npm start`, pero no hay instalador.

## Seguridad

Sentinel solo escucha en `127.0.0.1`. El acceso desde el móvil está apagado por defecto y exige un código de un solo uso. No indexa `.env` ni claves privadas. Para avisar de un problema de seguridad, lee [SECURITY.md](SECURITY.md).

## Contribuir

Las ideas, los errores y las mejoras son bienvenidos. Lee [CONTRIBUTING.md](CONTRIBUTING.md) (en inglés).

## Licencia

[MIT](LICENSE). Sentinel Fusion no está afiliado a Obsidian ni a Roblox.
