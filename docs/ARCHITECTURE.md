# Arquitectura (v0.2)

Sentinel Fusion es un único motor local en Node.js con cuatro entradas. Ninguna entrada habla con la red: todo ocurre en el equipo.

```
                 ┌──────────────── app/core.js (motor Sentinel) ────────────────┐
 Agentes  ──MCP──▶ app/mcp.js ─┐   índice · símbolos · grafo de imports · impacto   │
 (Claude, Codex)               ├─▶ contratos · ProofPack · memoria · CostGuard      │
 Terminal ──CLI──▶ bin/sentinel.js   cambios por agente · registro de actividad     │
 Ventana  ─HTTP──▶ app/server.js ──▶ ui/ (index.html, app.js, theme.css)            │
 Bandeja  ─IPC───▶ desktop/main.js (Electron: ventana + servidor + icono)           │
                 └──────────── estado en SENTINEL_HOME (JSON + JSONL) ─────────────┘
```

## Módulos

| Archivo | Responsabilidad |
| --- | --- |
| `app/core.js` | Clase `Sentinel`: proyectos, escaneo incremental con SHA-256, extracción heurística de símbolos e imports (JS/TS, Python, Luau/Lua, Markdown, otros por regex), grafo, `find`/`refs`/`outline`/`read`/`context`, `impact`, contratos y ProofPack, notas con anclas, `changes` por agente, registro de actividad. Estado en `state.json` con escritura atómica y bloqueo entre procesos. |
| `app/security.js` | Directorios excluidos, detección de rutas secretas (`.env`, claves, credenciales) y de claves privadas en contenido; redacción de secretos. Un archivo con secretos no se indexa ni se lee. |
| `app/agent-tools.js` | Las 9 herramientas para agentes (`sentinel_status`, `find`, `read`, `context`, `impact`, `check`, `contract_add`, `memory`, `remember`), su forma compacta, rutas flexibles, sugerencias ante errores de tecleo y la guía `AGENT_GUIDE`. Las usan tanto el MCP como la CLI. |
| `app/mcp.js` | Servidor MCP por stdio (JSON-RPC). Envía la guía en `instructions`, toma el nombre del cliente como agente y responde en forma compacta. |
| `bin/sentinel.js` | CLI: `add`, `use`, `scan`, `status`, `find`, `refs`, `read`, `context`, `changes`, `impact`, `contract`, `check`, `proof`, `remember`, `memory`, `setup claude|codex|agents`, `mcp`. `--json` compacto, `--full` completo. |
| `app/server.js` | HTTP en 127.0.0.1 con lista blanca de acciones. Rechaza Host distinto de localhost, Origin ajeno y `Sec-Fetch-Site` cruzado; CSP estricta, `nosniff`, `DENY` en frames. |
| `ui/` | Interfaz sin dependencias externas: grafo en canvas (física, zoom, animaciones con preferencia de movimiento), contratos, memoria, vista de agentes en vivo, ajustes. |
| `desktop/` | Electron: instancia única, ventana con `contextIsolation` y `sandbox`, bandeja con menú construido al clic derecho, cerrar a la bandeja, autoprueba (`npm run test:tray`). |

## Decisiones clave

- **Local y sin dependencias de ejecución.** `package.json` no tiene `dependencies`; Electron y electron-builder son solo de desarrollo/empaquetado.
- **Lectura selectiva para agentes.** El coste de una sesión de agente lo dominan los turnos (cada turno vuelve a procesar el contexto fijo del cliente) y los archivos leídos enteros. Por eso `find` devuelve el código de una definición única corta, acepta varias consultas a la vez y `read` devuelve solo el cuerpo de un símbolo. Ver `BENCHMARKS.md`.
- **Resultados heurísticos marcados como tales.** Imports y símbolos salen de expresiones regulares, no de un compilador; `impact` lo declara en `confidence`.
- **Evidencia verificable.** Los contratos son reglas deterministas (`contains`, `not_contains`, `regex`, `not_regex`, `unchanged`, `exists`) evaluadas sobre el contenido con hash; el ProofPack lleva un digest.
- **Memoria que caduca.** Una nota anclada a archivos pasa a `stale` cuando cambia el hash de alguno.
- **Privacidad.** El registro de actividad de agentes guarda herramienta, duración y tamaño, nunca argumentos ni contenido.

## Estado en disco (`SENTINEL_HOME`, por defecto en el perfil del usuario)

- `state.json`: proyectos, índice, contratos, notas, ajustes, benchmarks locales.
- `marks/<pid>.<agente>.json`: instantánea por agente para `changes`.
- `agent-activity.jsonl`: llamadas de agentes (sin contenido).
