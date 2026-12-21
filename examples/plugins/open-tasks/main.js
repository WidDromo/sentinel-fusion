// Sample plugin for Sentinel Fusion. It shows the four parts of the API:
// commands, the status bar, Markdown post-processing and events.
Sentinel.registerPlugin({
  id: 'open-tasks',
  onload(api) {
    const es = window.sfI18n && window.sfI18n.lang === 'es';
    const T = es
      ? { none: 'Sin tareas pendientes', one: '1 tarea pendiente', many: n => `${n} tareas pendientes`, cmd: 'Juntar tareas pendientes en una nota', empty: 'No hay tareas pendientes.', title: 'Tareas pendientes', done: n => `${n} tareas juntadas.` }
      : { none: 'No open tasks', one: '1 open task', many: n => `${n} open tasks`, cmd: 'Collect open tasks into a note', empty: 'There are no open tasks.', title: 'Open tasks', done: n => `Collected ${n} tasks.` };

    const open = () => api.notes.list().flatMap(n => n.text.split('\n')
      .filter(l => /^\s*[-*+]\s+\[ \]\s+\S/.test(l))
      .map(l => ({ note: n.title, task: l.replace(/^\s*[-*+]\s+\[ \]\s+/, '') })));

    const status = api.addStatusItem('');
    const refresh = () => { const n = open().length; status.set(n === 0 ? T.none : n === 1 ? T.one : T.many(n)); };
    refresh();
    api.on('note-save', refresh);
    api.on('refresh', refresh);

    api.addCommand({
      id: 'collect',
      name: T.cmd,
      callback: async () => {
        const list = open();
        if (!list.length) return api.notice(T.empty);
        const byNote = new Map();
        for (const t of list) byNote.set(t.note, [...(byNote.get(t.note) || []), t.task]);
        const body = [...byNote].map(([note, tasks]) => `## [[${note}]]\n${tasks.map(t => `- [ ] ${t}`).join('\n')}`).join('\n\n');
        const n = await api.notes.create(`# ${T.title}\n\n${body}\n`);
        api.notice(T.done(list.length));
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
