'use strict';
// Interface language. The interface is written in Spanish; this layer shows it in English
// by translating interface text as it appears. It never touches user content: notes,
// previews, canvas cards, code, file names or anything typed into a field.
(function () {
  let lang = 'en';
  try {
    const saved = localStorage.getItem('sentinel.lang');
    lang = saved === 'es' || saved === 'en' ? saved : (/^es\b/i.test(navigator.language || '') ? 'es' : 'en');
  } catch { /* storage unavailable */ }
  const locale = lang === 'es' ? 'es-CL' : 'en-US';
  document.documentElement.lang = lang;

  const EN = {
    // Navigation and shell
    'Workspace': 'Workspace', 'Grafo': 'Graph', 'Notas': 'Notes', 'Canvas': 'Canvas', 'Memoria': 'Memory',
    'Ajustes': 'Settings', 'Agentes': 'Agents', 'Reglas y evidencia': 'Rules and evidence', 'Resumen y evidencia': 'Summary and evidence',
    'Mapa del proyecto': 'Project map', 'Trazar ruta': 'Trace path', 'Explorador': 'Explorer', 'Inicio': 'Home',
    'Navegación principal': 'Main navigation', 'Proyectos': 'Projects', 'Proyecto': 'Project', 'Archivos recientes': 'Recent files',
    'Seleccionar proyecto': 'Select project', 'Añadir proyecto': 'Add project', 'Motor local': 'Local engine',
    'Comandos, archivos y contexto': 'Commands, files and context', 'Abrir paleta de comandos': 'Open command palette',
    'Paleta de comandos': 'Command palette', 'Paleta de comandos (Ctrl+K)': 'Command palette (Ctrl+K)',
    'Reindexar': 'Reindex', 'Reindexar proyecto': 'Reindex project', 'Indexar': 'Index', 'Local workspace': 'Local workspace',
    '· privado': '· private', 'Sin conexión a servicios externos': 'No connection to outside services', 'Solo en este equipo': 'Only on this computer',
    'Entorno local': 'Local environment', 'Proyecto local': 'Local project', 'Proyecto de demostración': 'Demo project',
    'Cargando índice local…': 'Loading local index…', 'Cargando...': 'Loading…', 'Cargando…': 'Loading…',
    'Preparando espacio local...': 'Preparing local workspace…', 'Índice sin cargar': 'Index not loaded',
    'Listo': 'Ready', 'Sin proyecto': 'No project', 'Mi proyecto': 'My project', 'Cerrar': 'Close', 'Esc': 'Esc',
    'Añade un proyecto para empezar': 'Add a project to get started', 'Añade una carpeta para empezar.': 'Add a folder to get started.',
    'Añade tu primer proyecto con +': 'Add your first project with +', 'Repositorio de código': 'Code repository',
    'Roblox / Luau': 'Roblox / Luau', 'Programación': 'Programming', 'Trabajo / documentos': 'Work / documents',
    'Carpeta del proyecto': 'Project folder', 'Nombre': 'Name', 'Tipo': 'Type', 'Elegir': 'Choose', 'Elegir…': 'Choose…',
    'Indexando nuevo proyecto…': 'Indexing new project…', 'Indexando proyecto local…': 'Indexing local project…',
    'Sentinel solo lee archivos compatibles dentro de la carpeta elegida y omite directorios de dependencias y archivos sensibles habituales.':
      'Sentinel only reads supported files inside the folder you choose, and skips dependency folders and common sensitive files.',
    'En el navegador, pega la ruta de la carpeta.': 'In the browser, paste the folder path.',
    'En el navegador, pega la ruta de tu carpeta. En Windows, la app de escritorio abre el selector.': 'In the browser, paste your folder path. On Windows, the desktop app opens a folder picker.',
    'Revisarás contenido real del proyecto, sin modificarlo.': 'You’ll look at the project’s real content without changing it.',
    'No se pudo contactar con el motor local': 'Couldn’t reach the local engine', 'Error local': 'Local error', 'Error': 'Error',
    'El motor local no responde. Reinicia Sentinel Fusion; si persiste, ejecuta': 'The local engine isn’t responding. Restart Sentinel Fusion. If it keeps happening, run',
    'para ver el error.': 'to see the error.', 'No disponible.': 'Not available.', 'Copiar': 'Copy', 'Ver todo': 'See all',
    'Selecciona y copia con Ctrl+C': 'Select and copy with Ctrl+C', 'Restaurar': 'Restore', 'Datos': 'Data', 'Estado': 'Status',
    'Inspector': 'Inspector', 'Cerrar inspector': 'Close inspector', 'Selecciona un archivo': 'Select a file', 'Vista previa': 'Preview',
    'Vista previa, solo lectura': 'Preview, read only', 'Ver archivo': 'View file', 'raíz': 'root', 'Overview': 'Overview',
    'Documentación': 'Documentation', 'Configuración': 'Settings', 'Actividad': 'Activity', 'Historial': 'History',

    // Command palette
    'Escribe un comando, archivo o pregunta…': 'Type a command, file or question…', '¿Qué necesitas encontrar?': 'What do you need to find?',
    '↑↓ navegar · Enter abrir ·': '↑↓ navigate · Enter open ·', 'comandos ·': 'commands ·', 'símbolos ·': 'symbols ·', 'memoria ·': 'memory ·',
    'señales ·': 'signals ·', 'archivos · Ctrl+O archivos · Ctrl+Shift+F señales': 'files · Ctrl+O files · Ctrl+Shift+F signals',
    'Sin resultados. Prefijos: > comandos · @ símbolos · # memoria · ! señales · / archivos': 'No results. Prefixes: > commands · @ symbols · # memory · ! signals · / files',
    'Contexto': 'Context', 'Nota': 'Note', 'Símbolo': 'Symbol', 'Archivo': 'File', 'Archivos': 'Files', 'Comando': 'Command', 'Señales': 'Signals',
    'Acción': 'Action', 'Plugin': 'Plugin', 'Categoría': 'Category', 'Abrir grafo': 'Open graph', 'Abrir la nota de hoy': 'Open today’s note',
    'Abrir o crear la nota de hoy': 'Open or create today’s note', 'Nuevo canvas': 'New canvas', 'Nueva nota': 'New note',
    'Acceso desde el móvil': 'Phone access', 'Ver señales sospechosas': 'Show suspicious signals', 'Sincronizar con Obsidian': 'Sync with Obsidian',

    // Graph
    'Ajustes del grafo': 'Graph settings', 'Filtros': 'Filters', 'Buscar archivos o símbolos': 'Search files or symbols',
    'Carpetas': 'Folders', 'Símbolos': 'Symbols', 'Huérfanos': 'Orphans', 'Nodos sin conexiones': 'Nodes with no connections',
    'Relaciones inferidas': 'Inferred relations', 'Importaciones deducidas, no confirmadas': 'Deduced imports, not confirmed',
    'Grupos': 'Groups', 'Por carpeta (dos primeros niveles de la ruta). Desmarca un grupo para ocultarlo.': 'By folder (first two levels of the path). Untick a group to hide it.',
    'Visualización': 'Display', 'Fuerzas': 'Forces', 'Fuerza central': 'Center force', 'Repulsión': 'Repulsion', 'Fuerza de arista': 'Link force',
    'Distancia de arista': 'Link distance', 'Grosor de arista': 'Link thickness', 'Tamaño de nodo': 'Node size', 'Umbral de etiquetas': 'Label threshold',
    'Flechas': 'Arrows', 'Dirección de las importaciones': 'Direction of imports', 'Tipos de nodo': 'Node types', 'Sin grupos': 'No groups',
    'Arrastra para mover o recolocar nodos · rueda para acercar · n/p recorre archivos · Enter abre': 'Drag to pan or move nodes · scroll to zoom · n/p steps through files · Enter opens',
    'Disposición estable': 'Layout settled', 'Encuadrar el grafo': 'Fit the graph', 'Acercar': 'Zoom in', 'Alejar': 'Zoom out', 'Ajustar': 'Fit',
    'Filtrar grafo': 'Filter graph', 'Grafo de dependencias del proyecto': 'Project dependency graph', 'Vista previa del grafo del proyecto': 'Project graph preview',
    'Sin nodos que mostrar': 'No nodes to show', 'Indexa el proyecto o revisa los filtros del panel.': 'Index the project or check the panel filters.',
    'Vista recortada a 2.500 nodos': 'View limited to 2,500 nodes', 'huérfano': 'orphan', 'huérfanos': 'orphans', 'componentes': 'components',
    'Importación inferida': 'Inferred import', 'Extraídas / inferidas': 'Extracted / inferred', 'extraída': 'extracted', 'Relaciones': 'Relations',
    'Depende de': 'Depends on', 'Conexiones del archivo': 'File connections', 'Sin conexiones detectadas en el índice.': 'No connections found in the index.',
    'Ningún archivo importa este (según el índice).': 'No file imports this one (according to the index).', 'Trazar desde aquí': 'Trace from here',
    'Sin archivos indexados': 'No indexed files', 'No se encontraron archivos.': 'No files found.', 'No se pudo leer el archivo.': 'Couldn’t read the file.',
    'Crear regla: este archivo no debe cambiar': 'Create rule: this file must not change', 'Archivo protegido: cualquier cambio hará fallar la regla.': 'Protected file: any change will make the rule fail.',
    'Mencionada en': 'Mentioned in', 'Buscar archivo, función o módulo...': 'Search file, function or module…', 'Ruta desde': 'Path from', 'Hasta': 'To',
    'Arma': 'Weapon', 'Sin ruta dirigida en el índice actual. Probá invertir el recorrido o indicar la ruta completa.': 'No directed path in the current index. Try reversing the direction or giving the full path.',
    'Cargando señales…': 'Loading signals…', 'Cliente': 'Client', 'Mapa del código': 'Code map',

    // Notes editor
    'Buscar en notas': 'Search notes', 'Buscar texto, enlaces o #etiquetas': 'Search text, links or #tags', 'Todas': 'All', 'Marcadores': 'Bookmarks',
    'Etiquetas': 'Tags', 'Hoy': 'Today', 'Nota de hoy': 'Today’s note', 'Lista de notas': 'Note list', 'Volver a la lista de notas': 'Back to note list',
    'Texto': 'Source', 'Dividido': 'Split', 'Lectura': 'Reading', 'Modo de vista': 'View mode', 'Texto y vista previa': 'Source and preview',
    'Solo texto': 'Source only', 'Solo lectura (Ctrl+E)': 'Reading only (Ctrl+E)', 'Guardado': 'Saved', 'Guardando…': 'Saving…', 'Sin guardar': 'Unsaved',
    'Error al guardar': 'Couldn’t save', 'Cambió en otro lado': 'Changed elsewhere', 'Vacía: no se guarda': 'Empty: not saved',
    'Marcador': 'Bookmark', 'Insertar plantilla': 'Insert template', 'Descargar como Markdown': 'Download as Markdown', 'Descargar .md': 'Download .md',
    'Eliminar nota': 'Delete note', 'Enlaces': 'Links', 'Esquema': 'Outline', 'Enlaces y esquema': 'Links and outline',
    'Enlaces entrantes': 'Backlinks', 'Menciones sin enlazar': 'Unlinked mentions', 'Enlaces salientes': 'Outgoing links', 'Enlazar': 'Link',
    'Ninguna nota enlaza aquí.': 'No notes link here.', 'Nada.': 'Nothing.', 'Sin enlaces. Escribe [[ para enlazar.': 'No links. Type [[ to link.',
    'Sin encabezados. Usa # Título, ## Sección…': 'No headings. Use # Title, ## Section…', 'Esta nota no tiene etiquetas.': 'This note has no tags.',
    'Aún no hay etiquetas. Escribe #algo en una nota.': 'No tags yet. Type #something in a note.', 'Sin marcadores. Usa ☆ en una nota.': 'No bookmarks. Use ☆ on a note.',
    'Sin notas todavía. Crea la primera.': 'No notes yet. Create the first one.', 'Aún no hay notas.': 'No notes yet.', 'Crear una nota': 'Create a note',
    'Crear nota nueva': 'Create new note', 'Nota inexistente': 'Note doesn’t exist', 'La nota ya no existe.': 'The note no longer exists.',
    'Escribe aquí tus notas': 'Write your notes here', 'Texto de la nota': 'Note text', 'Sin título': 'Untitled', 'sin título': 'untitled',
    '# Título\n\nEscribe. [[ enlaza otra nota o archivo, # crea etiquetas, - [ ] una tarea.': '# Title\n\nWrite. [[ links another note or file, # creates tags, - [ ] a task.',
    'Ctrl+B negrita · Ctrl+I cursiva · Ctrl+Enter tarea · Ctrl+E lectura · pega imágenes': 'Ctrl+B bold · Ctrl+I italic · Ctrl+Enter task · Ctrl+E reading · paste images',
    'Esta nota cambió en otro lado (otra ventana, el móvil, Obsidian o un agente).': 'This note changed somewhere else (another window, your phone, Obsidian or an agent).',
    'Ver la otra versión': 'See the other version', 'Quedarme con la mía': 'Keep mine', 'Tu versión quedó en el portapapeles.': 'Your version is on the clipboard.',
    'La imagen supera 3 MB.': 'The image is larger than 3 MB.', 'Mención enlazada.': 'Mention linked.',
    'No hay plantillas. Crea una nota con la etiqueta #plantilla (puedes usar {{fecha}}, {{hora}} y {{titulo}}).': 'No templates. Create a note tagged #template (you can use {{date}}, {{time}} and {{title}}).',
    '¿Eliminar esta nota? No se puede deshacer.': 'Delete this note? This can’t be undone.', 'Tarea': 'Task',
    'Ordena ideas en un tablero': 'Lay out ideas on a board', 'Markdown con': 'Markdown with', '[[enlaces]]': '[[links]]',
    'entre notas y a archivos de código,': 'between notes and to code files,', '#etiquetas': '#tags',
    ', tareas, tablas, callouts e imágenes pegadas. Se guardan solas y los agentes las leen como memoria del proyecto.': ', tasks, tables, callouts and pasted images. Notes save on their own, and agents read them as project memory.',
    'Consejo': 'Tip', 'Atención': 'Warning', 'Peligro': 'Danger', 'Pendiente': 'To do', 'Pregunta': 'Question', 'Hecho': 'Done', 'Cita': 'Quote',
    'Ejemplo': 'Example', 'Resumen': 'Summary', 'Importante': 'Important', 'Cuidado': 'Caution', 'Info': 'Info', 'Bug': 'Bug',
    'Propiedades': 'Properties',

    // Canvas
    'Crear un canvas': 'Create a canvas', 'Importar .canvas': 'Import .canvas', 'Descargar .canvas': 'Download .canvas', 'Exportar': 'Export',
    'Borrar canvas': 'Delete canvas', 'Eliminar canvas': 'Delete canvas', 'Eliminar': 'Delete', 'Eliminar selección (Supr)': 'Delete selection (Del)',
    'Herramientas del canvas': 'Canvas tools', 'Nombre del canvas': 'Canvas name', 'Volver a la lista de canvases': 'Back to canvas list',
    '+ Texto': '+ Text', '+ Nota': '+ Note', '+ Código': '+ Code', '+ Enlace': '+ Link', '+ Grupo': '+ Group',
    'Tarjeta de texto': 'Text card', 'Añadir una nota': 'Add a note', 'Añadir un archivo de código': 'Add a code file', 'Añadir enlace web': 'Add a web link',
    'Añadir grupo': 'Add a group', 'Color': 'Color', 'Sin color': 'No color', 'Rojo': 'Red', 'Naranja': 'Orange', 'Amarillo': 'Yellow', 'Verde': 'Green',
    'Azul': 'Blue', 'Morado': 'Purple', 'Cancelar edición': 'Cancel editing', 'Texto de la tarjeta': 'Card text', 'Etiqueta de la flecha': 'Arrow label',
    'Nombre del grupo': 'Group name', 'Añadir nota al canvas': 'Add note to canvas', 'Archivo de código (nombre o parte de la ruta)': 'Code file (name or part of the path)',
    'Dirección web (https://…)': 'Web address (https://…)', 'Debe empezar por https://': 'Must start with https://', 'Selecciona una tarjeta o una flecha.': 'Select a card or an arrow.',
    'No es un .canvas válido.': 'Not a valid .canvas file.', 'No se encontró ese archivo.': 'Couldn’t find that file.', 'Código': 'Code', '🔗 Enlace': '🔗 Link',
    'Sin canvases. Crea uno para ordenar ideas, notas y código en un tablero.': 'No canvases. Create one to lay out ideas, notes and code on a board.',
    'Tablero. Doble clic crea una tarjeta; arrastra los puntos para unir.': 'Board. Double-click to create a card; drag the dots to connect.',
    'Tarjetas de texto, notas, archivos de código y enlaces, unidas con flechas. Usa el mismo formato': 'Text cards, notes, code files and links, joined with arrows. Uses the same',
    'que Obsidian: se importa y exporta tal cual.': 'format as Obsidian: import and export as is.',
    'Este canvas cambió en otro lado (otra ventana o el móvil). ¿Cargar la otra versión? Si cancelas, se guardará la tuya encima.': 'This canvas changed somewhere else (another window or your phone). Load the other version? If you cancel, yours will be saved over it.',
    '¿Eliminar este canvas? No se puede deshacer.': 'Delete this canvas? This can’t be undone.',
    '# Idea central\nDoble clic en el fondo para crear tarjetas. Arrastra desde los puntos para unirlas.': '# Main idea\nDouble-click the background to create cards. Drag from the dots to connect them.',

    // Memory and rules
    'Memoria del proyecto': 'Project memory', 'Nueva nota de memoria': 'New memory note', 'Texto de la memoria': 'Memory text', 'Filtrar memoria': 'Filter memory',
    'Guardar nota': 'Save note', 'Ancla': 'Anchor', 'Sin ancla': 'No anchor', 'Decisión': 'Decision', 'Riesgo': 'Risk', 'Por resolver': 'Unresolved',
    'Importar .md': 'Import .md', 'Guardado en la memoria del proyecto': 'Saved to project memory', '¿Eliminar esta entrada de memoria?': 'Delete this memory entry?',
    '¿Abrir esta nota y reemplazar el borrador?': 'Open this note and replace the draft?', '¿Reemplazar el borrador por este Markdown?': 'Replace the draft with this Markdown?',
    'La nota supera los 16.000 caracteres.': 'The note is longer than 16,000 characters.', 'El archivo supera el límite de importación.': 'The file is over the import limit.',
    'El archivo es demasiado grande.': 'The file is too large.', 'Nota · desactualizada': 'Note · out of date', 'el código cambió': 'the code changed',
    ' · código cambió': ' · code changed', ' · el código enlazado cambió': ' · the linked code changed',
    'Qué aprendimos, qué cambió, qué hay que recordar… (nunca secretos)': 'What we learned, what changed, what to remember… (never secrets)',
    'Decisiones, riesgos y estado compartidos entre sesiones y agentes (Codex, Claude). Ancla una nota a un archivo y Sentinel avisará cuando ese código cambie.':
      'Decisions, risks and status shared across sessions and agents (Codex, Claude). Anchor a note to a file and Sentinel tells you when that code changes.',
    'La memoria del proyecto empieza aquí. Guarda decisiones y riesgos; Codex y Claude pueden leerlos con': 'Project memory starts here. Save decisions and risks; Codex and Claude can read them with',
    'Reglas del proyecto': 'Project rules', 'Nueva verificación': 'New check', 'Descripción': 'Description', 'Condición': 'Condition', 'Severidad': 'Severity',
    'Texto exacto': 'Exact text', 'Expresión regular': 'Regular expression', 'Guardar regla': 'Save rule', 'Ejecutar reglas': 'Run rules', 'Ejecutar verificaciones': 'Run checks',
    'Ver todas las reglas': 'See all rules', 'Eliminar regla': 'Delete rule', 'Exportar ProofPack': 'Export ProofPack', 'Evidencia': 'Evidence', 'Verificación': 'Check',
    'Debe contener': 'Must contain', 'No debe contener': 'Must not contain', 'Debe cumplir regex': 'Must match regex', 'No debe cumplir regex': 'Must not match regex',
    'Debe existir': 'Must exist', 'No debe cambiar (proteger)': 'Must not change (protect)', 'no debe cambiar': 'must not change', 'no debe contener': 'must not contain',
    'no debe cumplir regex': 'must not match regex', 'No modificar': 'Don’t modify', 'Bloqueante — exige confirmación': 'Blocking — needs confirmation', 'Menor': 'Minor',
    'Requiere atención': 'Needs attention', 'Sin evidencia': 'No evidence', 'sin evidencia': 'no evidence', 'sin revisión': 'not reviewed', 'reglas aprobadas': 'rules passing',
    'reglas nunca ejecutadas': 'rules never run', 'Verificando reglas…': 'Checking rules…', 'falló:': 'failed:', 'Verificación:': 'Check:',
    'Ej. conservar el cooldown del dash': 'E.g. keep the grow time', 'Ej. DASH_COOLDOWN = 0.65': 'E.g. GROW_TIME = 45',
    'Comprobación determinista contra el contenido actual del archivo.': 'Deterministic check against the file’s current content.',
    'Comprueba que el archivo exista dentro del proyecto.': 'Checks that the file exists inside the project.',
    'Se guarda el SHA-256 actual del archivo; cualquier cambio posterior hará fallar la regla. Útil para "no rompas esto".': 'The file’s current SHA-256 is saved; any later change makes the rule fail. Useful for "don’t break this".',
    'Regla registrada: queda "sin evidencia" hasta que la ejecutes.': 'Rule saved: it stays "no evidence" until you run it.',
    'No hay reglas registradas. Añade una a la derecha o protege un archivo desde el grafo.': 'No rules yet. Add one on the right or protect a file from the graph.',
    'Todavía no hay reglas. Protege un archivo desde el mapa o crea una regla en Reglas y evidencia.': 'No rules yet. Protect a file from the map or create a rule in Rules and evidence.',
    'Sin reglas, no hay nada que comprobar todavía.': 'With no rules, there’s nothing to check yet.', 'Nada pendiente. Todas las reglas tienen evidencia fresca.': 'Nothing pending. Every rule has fresh evidence.',
    '¿Eliminar esta regla? Su evidencia dejará de aparecer en el ProofPack.': 'Delete this rule? Its evidence will no longer appear in the ProofPack.',
    'Cada celda es una regla del proyecto. Una regla nunca ejecutada no cuenta como aprobada; si su archivo cambia, se marca como desactualizada. Un punto debajo indica que la regla es bloqueante.':
      'Each cell is a project rule. A rule that has never run doesn’t count as passing; if its file changes, it’s marked out of date. A dot below means the rule is blocking.',
    'Reglas deterministas (texto, regex o hash). Una regla sin ejecutar queda “sin evidencia”, nunca aprobada; si el archivo cambia pasa a “desactualizada”. No sustituyen tests de ejecución ni pruebas en Roblox Studio.':
      'Deterministic rules (text, regex or hash). A rule that hasn’t run stays “no evidence”, never passing; if the file changes it becomes “out of date”. They don’t replace runtime tests or testing in Roblox Studio.',
    'Reglas explícitas comprobadas contra el estado actual del archivo.': 'Explicit rules checked against the file’s current state.',
    'Resumen de inicio: reglas que fallan, memoria desactualizada y archivos cambiados desde su última sesión.': 'Start-up summary: failing rules, out-of-date memory and files changed since your last session.',
    'aparece el patrón prohibido': 'the forbidden pattern appears', 'falta el patrón requerido': 'the required pattern is missing', 'archivo ausente': 'file missing',
    'el archivo apareció': 'the file appeared', 'el archivo cambió desde la última comprobación': 'the file changed since the last check',
    'el archivo difiere de la versión protegida': 'the file differs from the protected version', 'el archivo ya no existe': 'the file no longer exists',
    'Memoria desactualizada:': 'Out-of-date memory:', 'notas de código cambiadas': 'notes with changed code', 'sin comparación': 'no comparison',
    'Demostración, ': 'Demo, ', 'Demostración': 'Demo', 'Carpeta': 'Folder', 'Interfaz': 'Interface', 'Bloqueante': 'Blocking',
    'Aprobada': 'Passing', 'Incumplida': 'Failing', 'Desactualizada': 'Out of date', 'desactualizada': 'out of date', 'nunca comprobada': 'never checked',
    'debe contener': 'must contain', 'debe cumplir regex': 'must match regex', 'debe existir': 'must exist', 'Riesgo bajo': 'Low risk', 'Riesgo medio': 'Medium risk',
    'Riesgo alto': 'High risk', 'Proteger': 'Protect', 'Sin evidencia — nunca comprobada': 'No evidence — never checked', 'Archivos y símbolos': 'Files and symbols',
    'Buscar archivos': 'Search files', '# Título · [[Nota]] · [[Archivo#función]] · #etiqueta': '# Title · [[Note]] · [[File#function]] · #tag',
    'Tareas pendientes': 'Open tasks', 'Resumen': 'Summary',

    // Context search
    'Buscar contexto': 'Search context', 'Consultar': 'Search', 'Límite orientativo de respuesta': 'Approximate answer limit',
    'Compacto · 600 tokens aprox.': 'Compact · about 600 tokens', 'Equilibrado · 1.200 tokens aprox.': 'Balanced · about 1,200 tokens', 'Amplio · 3.000 tokens aprox.': 'Wide · about 3,000 tokens',
    'Ej. dónde se controla el cooldown y el dash': 'E.g. where plants grow and get watered', 'Haz una búsqueda para ver fragmentos localizados.': 'Search to see matching snippets.',
    'Sin coincidencias. Prueba otros términos o un nombre de símbolo exacto.': 'No matches. Try other words or an exact symbol name.',
    'La búsqueda falló. Revisa el mensaje de error.': 'The search failed. Check the error message.', 'Coincidencia en nombre o símbolo; sin fragmentos relevantes.': 'Match on a name or symbol; no relevant snippets.',
    'Fragmentos pertinentes y estimaciones transparentes, sin promesas de ahorro inventadas.': 'Relevant snippets and transparent estimates, with no made-up savings claims.',
    'No es ahorro real medido.': 'Not measured real savings.', 'Métricas (estimadas)': 'Metrics (estimated)', 'reducción de contexto estimada por caracteres': 'estimated context reduction by characters',

    // Agents
    'Claude Code, Codex u otro agente usan este índice por MCP o por la CLI: localizan código, leen solo la función que necesitan, comprueban reglas y comparten memoria. Todo ocurre en este equipo.':
      'Claude Code, Codex and other agents use this index over MCP or the CLI: they find code, read only the function they need, check rules and share memory. Everything happens on this computer.',
    'Qué puede hacer el agente': 'What the agent can do', 'Conectar': 'Connect', 'Sin conectar': 'Not connected', 'en vivo': 'live', 'llamadas': 'calls', 'errores': 'errors',
    'tokens devueltos (aprox.)': 'tokens returned (approx.)', 'consultas locales registradas': 'local queries logged',
    'Localiza el archivo correcto antes de intervenir.': 'Finds the right file before making changes.',
    'Localiza símbolos y archivos por nombre, varios a la vez; con': 'Finds symbols and files by name, several at once; with', ', todos los usos.': ', every use.',
    'Estructura de un archivo o solo el cuerpo de una función, en vez del archivo entero.': 'A file’s structure, or just one function’s body, instead of the whole file.',
    'Fragmentos para preguntas abiertas, con límite de tokens.': 'Snippets for open questions, with a token limit.', 'Qué depende de un archivo antes de editarlo.': 'What depends on a file before you edit it.',
    'Comprueba las reglas después del cambio y genera evidencia.': 'Checks the rules after a change and records evidence.', 'Guarda decisiones ancladas a archivos para el siguiente agente.': 'Saves decisions anchored to files for the next agent.',
    'Sentinel no modifica la configuración de Claude ni de Codex. Copia el fragmento o ejecuta': 'Sentinel doesn’t change Claude’s or Codex’s settings. Copy the snippet or run',
    'en la carpeta del proyecto para crear su': 'in the project folder to create its',
    'Se registra herramienta, agente, duración y tamaño de la respuesta (caracteres/4). Nunca argumentos ni código. Archivo local: agent-activity.jsonl.':
      'Logs the tool, agent, duration and answer size (characters/4). Never arguments or code. Local file: agent-activity.jsonl.',
    'No equivale a tokens facturados. No mide consumo interno de Codex, Claude ni coste por tarea terminada.': 'Not the same as billed tokens. It doesn’t measure Codex’s or Claude’s internal usage or the cost per finished task.',
    'Aún no hay llamadas. Conecta un agente y pídele, por ejemplo: «usa sentinel_status y luego busca dónde se carga la configuración».': 'No calls yet. Connect an agent and ask it, for example: "use sentinel_status, then find where the settings are loaded".',
    'Ejecútalo en una terminal dentro de la carpeta del proyecto (queda solo para ese proyecto). Añade --scope user después de add para tenerlo en todos.': 'Run it in a terminal inside the project folder (it applies to that project only). Add --scope user after add to use it everywhere.',
    'O guarda esto como .mcp.json en la raíz del proyecto (solo ese proyecto). Claude Code pedirá aprobarlo al abrirlo.': 'Or save this as .mcp.json in the project root (that project only). Claude Code will ask you to approve it when it opens.',
    'Añádelo a ~/.codex/config.toml. Sin MCP, Codex también puede usar la CLI con --json.': 'Add it to ~/.codex/config.toml. Without MCP, Codex can also use the CLI with --json.',
    'Pégalo en AGENTS.md o CLAUDE.md del proyecto: enseña al agente el camino más barato.': 'Paste it into the project’s AGENTS.md or CLAUDE.md: it shows the agent the cheapest path.',
    'Sentinel · rendimiento por tarea': 'Sentinel · performance per task', 'Mediciones de Codex · ': 'Codex measurements · ',
    'Iniciá una medición desde la CLI con task start y cerrala con task stop. Para comparar, usá la misma etiqueta con --mode baseline.': 'Start a measurement from the CLI with task start and end it with task stop. To compare, use the same label with --mode baseline.',

    // Settings
    'Configuración local y explícita. Sin telemetría externa.': 'Local, explicit settings. No outside telemetry.', 'Experiencia': 'Experience', 'Idioma': 'Language',
    'Idioma de la interfaz. Tus notas y tu código no cambian.': 'Interface language. Your notes and code don’t change.',
    'Reducir animaciones': 'Reduce motion', 'Respeta también la preferencia del sistema operativo.': 'Also follows your operating system’s setting.',
    'Animar aunque el sistema las desactive': 'Animate even if the system turns animations off', 'Windows tiene apagados los efectos de animación; actívalo para ver las transiciones solo en Sentinel.': 'Windows has animation effects turned off; turn this on to see transitions in Sentinel only.',
    'Alto contraste': 'High contrast', 'Texto, bordes y etiquetas del grafo más marcados.': 'Stronger text, borders and graph labels.',
    'Minimizar a la bandeja': 'Minimize to tray', 'Al cerrar la ventana de escritorio, Sentinel seguirá disponible junto al reloj de Windows.': 'When you close the desktop window, Sentinel stays available next to the Windows clock.',
    'Privacidad': 'Privacy', 'Indexación y consultas en este dispositivo. Ningún código se envía a servidores de Sentinel.': 'Indexing and searches happen on this device. No code is sent to Sentinel servers.',
    'El modo bandeja requiere iniciar la aplicación de Electron. La interfaz web no puede crear un icono de bandeja del sistema.': 'Tray mode needs the desktop app. The web interface can’t create a system tray icon.',
    'Research preview ·': 'Research preview ·',
    'Incluye indexación local, grafo, impacto, reglas verificables, ProofPack 0.2, memoria compartida, CLI': 'Includes local indexing, a graph, change impact, checkable rules, ProofPack 0.2, shared memory, the',
    'y un servidor MCP experimental. Incluye notas con enlaces, canvas, plugins locales y acceso desde el móvil por red local.': 'CLI and an experimental MCP server. Also linked notes, a canvas, local plugins and phone access over your local network.',
    'Bóveda de Obsidian': 'Obsidian vault', 'Carpeta de la bóveda de Obsidian': 'Obsidian vault folder', 'C:\\Users\\tú\\Documents\\MiBóveda': 'C:\\Users\\you\\Documents\\MyVault',
    'Sincronizar': 'Sync', 'Sincronizando con Obsidian…': 'Syncing with Obsidian…', 'Bóveda sincronizada.': 'Vault synced.', 'Sincronizado con conflictos: revisa el detalle.': 'Synced with conflicts: check the details.',
    'Indica la carpeta de tu bóveda de Obsidian.': 'Enter your Obsidian vault folder.', 'En el navegador, pega la ruta de la bóveda. La app de escritorio abre el selector.': 'In the browser, paste the vault path. The desktop app opens a folder picker.',
    'Las notas viven también como .md en tu bóveda: edítalas en Obsidian y vuelven aquí. Si cambian en los dos lados no se pisa nada. Opcional: un mapa del código (dependencias, señales) para el grafo de Obsidian.':
      'Notes also live as .md files in your vault: edit them in Obsidian and they come back here. If they change on both sides, nothing gets overwritten. Optional: a code map (dependencies, signals) for Obsidian’s graph.',
    'Plugins': 'Plugins', 'Instalar': 'Install', 'Quitar': 'Remove', 'Carpeta de plugins:': 'Plugins folder:', 'Carpeta del plugin': 'Plugin folder',
    'Carpeta del plugin (con manifest.json y main.js)': 'Plugin folder (with manifest.json and main.js)', 'Incluidos con Sentinel': 'Included with Sentinel',
    'No hay plugins instalados.': 'No plugins installed.', 'Instalado. Actívalo con el interruptor.': 'Installed. Turn it on with the switch.', 'Indica la carpeta del plugin.': 'Enter the plugin folder.',
    '. Guía para crear uno:': '. Guide to building one:', 'Plugin no esperado:': 'Unexpected plugin:', 'main.js no llamó a Sentinel.registerPlugin': 'main.js didn’t call Sentinel.registerPlugin',
    'no se pudo cargar main.js': 'couldn’t load main.js', 'El plugin': 'The plugin', '¿Quitar este plugin? Se borran sus archivos de la carpeta de plugins.': 'Remove this plugin? Its files are deleted from the plugins folder.',
    'Un plugin es código JavaScript que corre dentro de Sentinel con acceso a tus notas y archivos indexados. Activa solo plugins que entiendas o de alguien en quien confíes.':
      'A plugin is JavaScript code that runs inside Sentinel with access to your notes and indexed files. Only turn on plugins you understand or that come from someone you trust.',
    '»? Podrá leer y modificar tus notas y leer los archivos indexados.': '"? It will be able to read and change your notes and read indexed files.', '¿Activar «': 'Turn on "',
    'Móvil': 'Phone', 'Activar acceso desde el móvil': 'Turn on phone access', 'Desactivar acceso desde el móvil': 'Turn off phone access',
    'Abre tus notas y canvases desde el teléfono, en la misma red Wi-Fi. La conexión no pasa por internet. Para entrar, el móvil necesita el código de 6 cifras que aparece aquí; cada código sirve una vez.':
      'Open your notes and canvases on your phone, on the same Wi-Fi network. The connection doesn’t go through the internet. To get in, the phone needs the 6-digit code shown here; each code works once.',
    'Windows puede pedir permiso de firewall la primera vez: acepta solo para «Redes privadas». Desde el móvil no se pueden añadir proyectos, cambiar ajustes ni instalar plugins.':
      'Windows may ask for firewall permission the first time: allow it for "Private networks" only. A phone can’t add projects, change settings or install plugins.',
    'Apagado. Nadie más en la red puede ver Sentinel.': 'Off. Nobody else on the network can see Sentinel.', 'No se encontró una red local. Conéctate a una Wi-Fi.': 'No local network found. Connect to a Wi-Fi network.',
    'En el móvil, abre el navegador y entra en:': 'On your phone, open the browser and go to:', 'Código de emparejamiento': 'Pairing code',
    '. Para añadirlo a la pantalla de inicio, usa «Añadir a pantalla de inicio» en el menú del navegador.': '. To add it to your home screen, use "Add to Home screen" in the browser menu.',

    // Server messages
    'Acción desconocida': 'Unknown action', 'Archivo binario': 'Binary file', 'Archivo fuera del proyecto': 'File outside the project', 'Archivo no indexado': 'File not indexed',
    'Archivo no válido': 'Invalid file', 'Archivo protegido (posible secreto)': 'Protected file (possible secret)', 'Argumentos no válidos': 'Invalid arguments',
    'Canvas no válido': 'Invalid canvas', 'Carpeta no válida': 'Invalid folder', 'Demasiados canvases en este proyecto': 'Too many canvases in this project',
    'Descripción requerida': 'Description required', 'Desde el móvil esta acción no está disponible': 'This action isn’t available from a phone', 'Ejemplo no válido': 'Invalid sample',
    'El canvas es demasiado grande': 'The canvas is too large', 'El contenido no coincide con el tipo de imagen': 'The content doesn’t match the image type',
    'El id del plugin debe ser minúsculas, números y guiones': 'The plugin id must use lowercase letters, numbers and hyphens', 'El plugin no tiene main.js': 'The plugin has no main.js',
    'Elige una carpeta de proyecto, no toda la carpeta de usuario': 'Choose a project folder, not your whole user folder', 'Enlace simbólico no permitido': 'Symbolic links aren’t allowed',
    'Escribe un símbolo o nombre de archivo': 'Type a symbol or file name', 'Escribe una búsqueda': 'Type a search', 'Estado bloqueado por otro proceso de Sentinel; reintenta': 'Another Sentinel process has the data locked; try again',
    'Falta el argumento query': 'Missing argument: query', 'Fecha no válida (usa ISO 8601)': 'Invalid date (use ISO 8601)', 'Indexa el proyecto primero': 'Index the project first',
    'Indica la carpeta del plugin (ruta absoluta)': 'Enter the plugin folder (full path)', 'Indica la ruta absoluta de tu bóveda de Obsidian': 'Enter the full path of your Obsidian vault',
    'La carpeta de destino es un enlace simbólico': 'The destination folder is a symbolic link', 'La carpeta de la bóveda no existe': 'The vault folder doesn’t exist',
    'La imagen supera 3 MB': 'The image is larger than 3 MB', 'Límite de 50 proyectos': 'Limit of 50 projects', 'No es una carpeta': 'Not a folder',
    'No se encontró la carpeta del plugin': 'Couldn’t find the plugin folder', 'No se permite indexar la raíz de un disco': 'Indexing a whole drive isn’t allowed', 'Nota vacía': 'Empty note',
    'Patrón requerido (máx. 500 caracteres)': 'Pattern required (max. 500 characters)', 'Petición no válida': 'Invalid request', 'Plugin no válido': 'Invalid plugin',
    'Proyecto eliminado durante la indexación': 'Project removed during indexing', 'Proyecto inexistente': 'Project doesn’t exist', 'Regla no válida': 'Invalid rule',
    'Revisá la longitud o si hay claves privadas en la nota': 'Check the length, or whether the note contains private keys', 'Ruta fuera del proyecto': 'Path outside the project',
    'Ruta no válida': 'Invalid path', 'Selecciona un archivo indexado': 'Select an indexed file', 'Selecciona un proyecto': 'Select a project', 'Solo desde el PC': 'Only from the PC',
    'Solo se aceptan imágenes PNG, JPG, GIF o WebP': 'Only PNG, JPG, GIF or WebP images are accepted', 'Índice desactualizado. Reindexá antes de consultar la ruta.': 'The index is out of date. Reindex before tracing the path.',
    'Indica un identificador (p. ej. handleRequest)': 'Enter an identifier (e.g. handleRequest)', 'No hay proyecto. Ejecuta: sentinel add <carpeta>': 'No project. Run: sentinel add <folder>',
    'Coincidencia exacta de símbolo/archivo en el índice; no fue necesario leer archivos.': 'Exact symbol or file match in the index; no files needed to be read.',
    'Demo: las comprobaciones automáticas se limitan a las reglas registradas. No equivalen a pruebas dentro de Roblox Studio.': 'Demo: automatic checks only cover the registered rules. They are not tests inside Roblox Studio.'
  };

  // Text built from pieces: [Spanish pattern, English replacement].
  const PATTERNS = [
    [/^Listo · (.+)$/, 'Ready · $1'],
    [/^Proyecto activo: (.+)$/, 'Active project: $1'],
    [/^Proyecto indexado: (.+)$/, 'Project indexed: $1'],
    [/^(\d+) tarjetas? · (.+)$/, (m, n, d) => `${n} card${n === '1' ? '' : 's'} · ${d}`],
    [/^([\d.,]+) palabras? · ([\d.,]+) caracteres?$/, (m, w, c) => `${w} word${w === '1' ? '' : 's'} · ${c} character${c === '1' ? '' : 's'}`],
    [/^([\d.,]+) archivos? · ([\d.,]+) en caché(.*)$/, (m, a, b, rest) => `${a} files · ${b} cached${tr(rest)}`],
    [/^(\d+) componentes?$/, '$1 components'], [/^(\d+) huérfanos?$/, '$1 orphans'],
    [/^(\d+) tareas? pendientes?$/, (m, n) => `${n} open task${n === '1' ? '' : 's'}`],
    [/^Buscar contexto: “(.*)”$/, 'Search context: “$1”'],
    [/^Símbolo · L(\d+)$/, 'Symbol · L$1'],
    [/^Activar (.+)$/, 'Turn on $1'],
    [/^Eliminar regla: (.+)$/, 'Delete rule: $1'],
    [/^indexado hace un momento$/, 'indexed just now'], [/^indexado el (.+)$/, 'indexed on $1'], [/^indexado hace (.+)$/, 'indexed $1 ago'], [/^sin indexar$/, 'not indexed'],
    [/^Archivo no indexado: (.+?)( \(excluido o creado después del último escaneo\)\.)?$/, (m, f, x) => `File not indexed: ${f}${x ? ' (excluded or created after the last scan).' : ''}`],
    [/^Falta el argumento (.+)$/, 'Missing argument: $1'],
    [/^Proyecto no encontrado: (.+)$/, 'Project not found: $1'],
    [/^Ancla no válida: (.*)$/, 'Invalid anchor: $1'], [/^Regex no válida: (.*)$/, 'Invalid regex: $1'],
    [/^Conflicto: la nota cambió \(rev (\d+), esperabas (\d+)\)\. Relee y combina antes de guardar\.$/, 'Conflict: the note changed (rev $1, you expected $2). Reread and merge before saving.'],
    [/^Conflicto: el canvas cambió \(rev (\d+)\)\. Recárgalo antes de guardar\.$/, 'Conflict: the canvas changed (rev $1). Reload it before saving.'],
    [/^La carpeta no está registrada\. Ejecuta: (.+)$/, 'The folder isn’t registered. Run: $1'],
    [/^No indexado a propósito: (.+) parece contener secretos \(claves, credenciales\)\. Sentinel no lo lee ni lo envía\.$/, 'Deliberately not indexed: $1 seems to contain secrets (keys, credentials). Sentinel doesn’t read or send it.'],
    [/^Símbolo no encontrado en (.+): (.+)\. Usa sentinel_read sin symbol para ver la estructura\.$/, 'Symbol not found in $1: $2. Use sentinel_read without symbol to see the structure.'],
    [/^(.+) no es un archivo válido o pesa más de 2 MB$/, '$1 isn’t a valid file or is larger than 2 MB'],
    [/^(\d+) líneas$/, '$1 lines'], [/^(\d+) líneas · (.*)$/, '$1 lines · $2'],
    [/^(\d+) notas?$/, (m, n) => `${n} note${n === '1' ? '' : 's'}`],
    [/^(\d+) archivos?$/, (m, n) => `${n} file${n === '1' ? '' : 's'}`],
    [/^(\d+) señales?$/, (m, n) => `${n} signal${n === '1' ? '' : 's'}`],
    [/^(\d+) reglas?$/, (m, n) => `${n} rule${n === '1' ? '' : 's'}`],
    [/^(\d+) enlaces?$/, (m, n) => `${n} link${n === '1' ? '' : 's'}`],
    [/^hace (\d+) (min|h|d)$/, '$1 $2 ago'],
    [/^(\d+) de (\d+)$/, '$1 of $2'],
    [/^(\d+) sin evidencia$/, '$1 with no evidence'],
    [/^(\d+) reglas? nunca ejecutadas?$/, (m, n) => `${n} rule${n === '1' ? '' : 's'} never run`],
    [/^(\d+) reglas? aprobadas?$/, (m, n) => `${n} rule${n === '1' ? '' : 's'} passing`],
    [/^(\d+) propiedades? con varios escritores posibles$/, '$1 properties with several possible writers'],
    [/^(\d+) relaciones?$/, (m, n) => `${n} relation${n === '1' ? '' : 's'}`],
    [/^(\d+) archivos? reutilizados?$/, (m, n) => `${n} reused file${n === '1' ? '' : 's'}`],
    [/^Mediciones de Codex · (.+)$/, 'Codex measurements · $1'],
    [/^Ir a (.+)$/, (m, v) => `Go to ${tr(v)}`],
    [/^(Sin evidencia|Aprobada|Incumplida|Desactualizada): (.+)$/, (m, s, rest) => `${tr(s)}: ${rest}`],
    [/^(Bloqueante|Importante|Menor) · (.+)$/, (m, s, rest) => `${tr(s)} · ${tr(rest)}`]
  ];

  const own = k => Object.prototype.hasOwnProperty.call(EN, k);
  function trOne(core) {
    if (own(core)) return EN[core];
    for (const [re, rep] of PATTERNS) if (re.test(core)) return core.replace(re, rep);
    return null;
  }
  function tr(s) {
    if (lang === 'es' || typeof s !== 'string' || !s) return s;
    const lead = s.match(/^\s*/)[0], trail = s.match(/\s*$/)[0], core = s.trim();
    if (!core) return s;
    const whole = trOne(core);
    if (whole !== null) return lead + whole + trail;
    // Status lines built from pieces, e.g. "Demo, Roblox / Luau, 5 archivos, indexado hace un momento".
    for (const sep of [' · ', ', ']) {
      if (!core.includes(sep)) continue;
      let changed = false;
      const parts = core.split(sep).map(p => { const t = trOne(p.trim()); if (t !== null) { changed = true; return t; } return p; });
      if (changed) return lead + parts.join(sep) + trail;
    }
    return s;
  }

  // User content and code are never translated.
  const SKIP = '.md, .cv-md, .md-code, textarea, pre, code, kbd, script, style, svg, [contenteditable], .no-i18n, #w-editor, #w-preview, .cv-node .cv-body, .file-source, .source-view, .w-list .w-item-title, .graph-label-user';
  const ATTRS = ['placeholder', 'title', 'aria-label', 'data-tip'];
  const skipped = el => !!(el && el.closest && el.closest(SKIP));

  function translateTree(root) {
    if (lang === 'es' || !root) return;
    if (root.nodeType === 3) { if (!skipped(root.parentElement)) { const t = tr(root.nodeValue); if (t !== root.nodeValue) root.nodeValue = t; } return; }
    if (root.nodeType !== 1 || skipped(root)) return;
    translateAttrs(root);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: n => (n.nodeType === 1 && skipped(n)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
    });
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.nodeType === 1) translateAttrs(n);
      else { const t = tr(n.nodeValue); if (t !== n.nodeValue) n.nodeValue = t; }
    }
  }
  function translateAttrs(el) {
    for (const a of ATTRS) { const v = el.getAttribute(a); if (v) { const t = tr(v); if (t !== v) el.setAttribute(a, t); } }
    if (el.tagName === 'INPUT' && (el.type === 'button' || el.type === 'submit') && el.value) el.value = tr(el.value);
  }

  if (lang !== 'es') {
    const observer = new MutationObserver(list => {
      for (const m of list) {
        if (m.type === 'childList') m.addedNodes.forEach(translateTree);
        else if (m.type === 'characterData') { if (!skipped(m.target.parentElement)) { const t = tr(m.target.nodeValue); if (t !== m.target.nodeValue) m.target.nodeValue = t; } }
        else if (m.type === 'attributes' && !skipped(m.target)) translateAttrs(m.target);
      }
    });
    const start = () => {
      translateTree(document.body);
      observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    };
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start, { once: true });
    const nativeConfirm = window.confirm.bind(window), nativeAlert = window.alert.bind(window), nativePrompt = window.prompt.bind(window);
    window.confirm = msg => nativeConfirm(tr(String(msg)));
    window.alert = msg => nativeAlert(tr(String(msg)));
    window.prompt = (msg, def) => nativePrompt(tr(String(msg)), def);
  }

  window.sfI18n = {
    lang, locale, tr,
    setLang(next) { try { localStorage.setItem('sentinel.lang', next); } catch { /* */ } location.reload(); }
  };
})();
