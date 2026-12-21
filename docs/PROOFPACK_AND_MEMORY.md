# Diseño de Contract / Evidence / ProofPack / Continuity

Objetivo: que una IA no pueda declararse exitosa solo porque escribió "terminado". Cada requisito debe tener una fuente, estado y evidencia rastreable.

## Esquema propuesto (no presente completo en v0.1)

```json
{
  "schema_version": "0.2-draft",
  "task_id": "local-task-01",
  "project_id": "project-001",
  "requirements": [{
    "id":"REQ-1","text":"No alterar las salidas del mapa",
    "severity":"blocker","status":"unknown",
    "check_ids":["CHK-1"]
  }],
  "evidence": [{
    "id":"EV-1","check_id":"CHK-1","status":"passed",
    "method":"deterministic-test","timestamp":"ISO-8601",
    "inputs":[{"path":"src/...","sha256":"..."}],
    "test_runner":"name and version","output_ref":"local-artifact-path"
  }],
  "unverified": [], "environment": {"os":"...","tool_versions":{}}
}
```

Nunca usar esta muestra como ProofPack de una prueba real. En el código, usar IDs estables, validar esquema, sanitize de rutas, evitar incluir fragmentos secretos y limitar tamaño de export.

## Estados

- `passed`: comprobación concluyente, entradas frescas y test válido.
- `failed`: violación reproducible del requisito.
- `unknown`: falta evidencia suficiente, herramienta no disponible, caso no ejecutado.
- `stale`: evidencia fue válida en otra versión, pero cambiaron entradas/dependencias y debe volver a comprobarse.
- `not_applicable`: caso no aplica por configuración, con justificación.

## Memoria

- `STATE`: qué se está construyendo, qué se completó y qué sigue.
- `DECISIONS`: decisiones importantes, razones, alternativas, implicaciones.
- `EVIDENCE`: hash, fuentes, verificaciones, tiempos y estado.
- `RISKS`: incompatibilidades, fallas y limitaciones conocidas.
- Nunca almacenar chain-of-thought de modelos ni conversaciones enteras por defecto.
- Memoria aislada por proyecto y opcionalmente por workspace/organización. Debe permitir edición y borrado.

## Detección de conflictos

Dos agentes editan el mismo proyecto: antes de aplicar cambios comparar base hash/commit y última modificación, emitir diff y requerir resolución manual si los cambios se superponen. Nunca sobreescribir silenciosamente.

## Casos de prueba imprescindibles

- Requisito aprobado > modificar archivo observado > pasa a `stale`.
- Requisito sin test > `unknown`, nunca `passed`.
- Cambio de proyecto > no reutilizar evidencia de otro.
- Export ProofPack > redacción de secretos + import seguro.
- Dos agentes editan simultáneamente > conflicto detectable sin pérdida de trabajo.
