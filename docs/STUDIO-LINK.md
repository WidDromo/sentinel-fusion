# Sentinel Fusion 0.3 · Studio Link

El panel de Proyecto muestra el estado de Studio, relaciones, archivos reutilizados y mediciones. El grafo añade nodos para propiedades escritas desde varios scripts. Revisá los sitios de escritura antes de concluir que chocan. Dos scripts pueden trabajar sobre objetos distintos.

## Flujo local

1. Ejecutá `node app/live.js PLACE_ID` para crear el perfil de conexión en el directorio privado de Sentinel. El servidor escucha en 127.0.0.1:47837. La vista web usa el puerto 47838. La app de escritorio detecta el perfil al iniciar y levanta su propio servidor. Usá un solo servidor a la vez.
2. Para Studio se requiere el plugin local de `studio/SentinelLink.luau`. El plugin requiere los ajustes privados LinkPlace, LinkClient y LinkServer correspondientes a place, client y server de studio-link.json. Provisionar mediante la API de plugins autorizada en Studio. Nunca compartir el perfil ni incluirlo en un repositorio.
3. Tras la primera sincronización aparece un proyecto Studio independiente. El plugin escucha cambios del editor y del árbol en modo edición. Ignora Respaldos y Cuarentena de ServerStorage. Los cambios no publicados del editor también se reflejan en el espejo local. No se escribe en el juego.
4. Los archivos que salen del espejo se archivan localmente en history-PLACE_ID. Los límites actuales son 3000 scripts, 450000 bytes por script y 45 MB en total. Los cambios se agrupan antes de actualizar el índice. Si se interrumpe el envío se solicita otra instantánea.

## Consultas

```powershell
node bin/sentinel.js brief "Dash Cooldown" --project MiJuego --budget 320
node bin/sentinel.js brief "Dash Cooldown" --project MiJuego --known ID1,ID2
node bin/sentinel.js conflicts Health WalkSpeed --project MiJuego
```

En MCP, pasar `known: []` a sentinel_context activa el formato corto. Reutilizar identificadores solo cuando el contenido anterior permanezca disponible en el contexto del agente. Una búsqueda exacta devuelve tríos de archivo, línea y símbolo.

## Consumo por tarea

Desde una sesión de Codex con Sentinel SMART activo y Node con node:sqlite disponible, ejecutar al comenzar y terminar cada intervalo.

```powershell
node bin/sentinel.js task start "Prueba A" --mode baseline --project MiJuego
# Realizar la tarea de referencia
node bin/sentinel.js task stop --project MiJuego
node bin/sentinel.js task start "Prueba A" --mode fusion --project MiJuego
# Repetir desde condiciones equivalentes con el mismo modelo y pruebas
node bin/sentinel.js task stop --project MiJuego
node bin/sentinel.js task list --project MiJuego
```

La referencia se selecciona por proyecto, etiqueta y modelos. El operador debe comprobar que ambas tareas tengan la misma dificultad y calidad. La diferencia puede ser negativa. Los tokens en caché son parte de los de entrada. La herramienta lee los contadores disponibles al abrir y cerrar el intervalo. No mide facturación. Las llamadas simultáneas en el mismo hilo pueden contaminar la comparación. El benchmark de recuperación mide caracteres serializados, no tokens del modelo.
