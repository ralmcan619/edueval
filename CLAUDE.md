# EduEval: instrucciones para Claude

EduEval es una PWA estática (`index.html` con todo el código, `sw.js`, `manifest.webmanifest`,
`_headers`). Los datos de cada docente se guardan cifrados en su dispositivo. Repositorio:
`ralmcan619/edueval`, rama principal `main`.

## Fuentes de referencia

- **Séneca:** usa solo `docs/manual-seneca.md`. No vuelvas a leer `CuadernoSeneca.pdf`. El manual es de
  2019-2020 (normativa de 2016): si una ruta de menú o pantalla importa, avisa de que hay que
  comprobarla en la versión actual de Séneca.
- **Publicación y uso:** `LEEME.md`. **Comprobaciones:** `tests/LEEME.md`.

## Método de trabajo (obligatorio)

1. **Auditar sin modificar.** Antes de cambiar nada, lee y analiza. Una auditoría no edita archivos,
   no crea ramas ni hace commits: termina con un informe de hallazgos (archivo:línea, gravedad, efecto).
2. **Proponer y esperar aprobación.** Presenta cada mejora (qué, por qué, archivos afectados, riesgo)
   y **no la apliques hasta que yo la apruebe de forma explícita**. Una aprobación vale solo para la
   mejora aprobada, no para las siguientes.
3. **Una rama por mejora.** Cada mejora aprobada va en su propia rama creada desde `main` actualizado:
   `fix/…` para errores, `feat/…` para funciones, `docs/…` para documentación (nombres en español,
   minúsculas y con guiones). No mezcles mejoras en una misma rama.
4. **Comprobaciones antes y después.**
   - Antes de tocar código: ejecuta `node tests/comprobar.js` y anota el resultado de partida.
   - Después: vuelve a ejecutarlo y compara. Comprueba también lo concreto de la mejora (el caso que
     arregla y los que podría romper).
   - Si cambias un `<script>` en línea, actualiza sus hashes de la CSP en `index.html` **y** en
     `_headers`; si no, la app no arranca.
   - Informa del resultado real, también si algo falla o no se pudo comprobar.
5. **PR.** Commit con mensaje claro en español, push de la rama y pull request contra `main` con:
   resumen, motivo, comprobaciones antes/después y riesgos. **No fusiones el PR:** lo reviso y fusiono yo.

## Reglas del proyecto

- No introduzcas dependencias externas ni peticiones a otros dominios sin proponerlo antes: la CSP
  solo permite `connect-src https://generativelanguage.googleapis.com`.
- No cambies el formato de los datos guardados sin una migración y sin probarla con una copia de
  seguridad.
- Los datos del alumnado son personales: nunca los uses en ejemplos, registros, commits ni peticiones
  a servicios externos.

## Entorno

- `git` no está en el PATH de PowerShell. Usa el de GitHub Desktop:
  `& "$env:LOCALAPPDATA\GitHubDesktop\app-3.7.1\resources\app\git\cmd\git.exe"` (la carpeta
  `app-x.y.z` cambia al actualizar GitHub Desktop).
- Windows 11, PowerShell 5.1.
