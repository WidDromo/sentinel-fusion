// Plugin de ejemplo para Sentinel Fusion. Muestra las cuatro piezas de la API:
// comandos, barra de estado, post-procesado de Markdown y eventos.
Sentinel.registerPlugin({
  id: 'tareas-pendientes',
  onload(api) {
    const open = () => api.notes.list().flatMap(n => n.text.split('\n')
      .filter(l => /^\s*[-*+]\s+\[ \]\s+\S/.test(l))
      .map(l => ({ note: n.title, task: l.replace(/^\s*[-*+]\s+\[ \]\s+/, '') })));

    const status = api.addStatusItem('');
    const refresh = () => { const n = open().length; status.set(n === 0 ? 'Sin tareas pendientes' : n === 1 ? '1 tarea pendiente' : `${n} tareas pendientes`); };
    refresh();
    api.on('note-save', refresh);
    api.on('refresh', refresh);

    api.addCommand({
      id: 'juntar',
      name: 'Juntar tareas pendientes en una nota',
      callback: async () => {
        const list = open();
        if (!list.length) return api.notice('No hay tareas pendientes.');
        const byNote = new Map();
        for (const t of list) byNote.set(t.note, [...(byNote.get(t.note) || []), t.task]);
        const body = [...byNote].map(([note, tasks]) => `## [[${note}]]\n${tasks.map(t => `- [ ] ${t}`).join('\n')}`).join('\n\n');
        const n = await api.notes.create(`# Tareas pendientes\n\n${body}\n`);
        api.notice(`${list.length} tareas juntadas.`);
        setTimeout(() => api.notes.open(n.id), 300);
      }
    });

    api.registerMarkdownPostProcessor(el => {
      for (const li of el.querySelectorAll('li, p')) {
        if (/\b(TODO|FIXME)\b/.test(li.textContent)) li.classList.add('tp-flag');
      }
    });
  },
  onunload() {}
});
