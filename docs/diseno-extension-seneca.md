# Diseño: extensión de Chrome «EduEval ↔ Cuaderno Séneca»

> Estado: **propuesta de diseño, sin código.** Pendiente de aprobación. Referencia de Séneca:
> `docs/manual-seneca.md` (capturas de 2019-2020: las pantallas reales deben comprobarse con las
> grabaciones de la sección 9).

## 1. Objetivo

Una extensión de Chrome que, **una clase cada vez**, permita:

1. **Traer alumnado** de Séneca a EduEval.
2. **Preparar el cuaderno** de Séneca (categoría y modelo de calificación) y **crear actividades**
   evaluables con sus **criterios**.
3. **Enviar notas** de EduEval al cuaderno de Séneca.

Requisitos fijos:

- **Vista previa y confirmación antes de escribir cualquier cosa en Séneca.**
- **Una clase cada vez:** grupo + materia + evaluación.
- **Emparejar alumnado por nombre, confirmarlo una sola vez y guardar el identificador de Séneca.**

## 2. Principios

| Principio | Qué significa en la práctica |
|---|---|
| Sin servidor | Todo ocurre en el navegador del docente. Ningún dato sale a terceros. |
| Los datos viven en EduEval | Los identificadores de Séneca se guardan en EduEval, cifrados con el resto. La extensión no conserva datos personales entre sesiones. |
| La extensión no conoce contraseñas | Usa la sesión de Séneca que el docente ya ha abierto. Nunca lee ni guarda credenciales. |
| Imitar al docente, no a Séneca | Solo rellena las mismas pantallas que usaría el docente. No llama a direcciones internas de Séneca. |
| Fallar cerrado | Si una pantalla no es la esperada, la extensión se detiene y no escribe nada. |
| El último clic es del docente (v1) | La extensión rellena y resalta; el botón **Grabar/Confirmar** de Séneca lo pulsa el docente. |

## 3. Arquitectura

```
┌──────────────── EduEval (pestaña 1) ────────────────┐      ┌──────── Séneca (pestaña 2) ────────┐
│ Panel «Séneca»                                      │      │ Script de contenido de la extensión│
│  · Exportar paquete de clase  ──(archivo .json)──►  │ ───► │  · Lee la pantalla abierta         │
│  · Importar alumnado de Séneca ◄──(archivo .json)── │ ◄─── │  · Panel lateral: vista previa,    │
│  · Emparejamiento y senecaId (guardado cifrado)     │      │    confirmación, progreso, informe │
└─────────────────────────────────────────────────────┘      └────────────────────────────────────┘
```

**Intercambio por archivo («paquete de clase»), recomendado para la v1:**

- Funciona también con la versión de archivo único de EduEval (`file://`), donde no hay canal directo.
- No obliga a abrir la CSP de EduEval ni a que la página hable con la extensión.
- El paquete es legible: el docente sabe exactamente qué datos pasan.
- Alternativa para una v2: canal directo con `externally_connectable` limitado al dominio publicado de
  EduEval. Más cómodo, pero añade superficie y solo sirve para la versión publicada.

**Piezas de la extensión (Manifest V3):**

| Pieza | Función |
|---|---|
| Script de contenido (solo en el dominio de Séneca) | Reconoce la pantalla, lee listas y rellena formularios. |
| Panel lateral | Carga del paquete, vista previa, confirmación, progreso e informe final. |
| Mapa de pantallas | Selectores y textos esperados de cada pantalla de Séneca, versionado. Se construye con las grabaciones. |

Permisos mínimos: `sidePanel`, `storage` (solo preferencias, sin datos personales) y
`host_permissions` únicamente para el dominio de Séneca. Sin código remoto, sin analítica, sin
`<all_urls>`.

## 4. Cambios necesarios en EduEval

Cada uno irá en su rama y PR, según el método de `CLAUDE.md`:

| Rama propuesta | Cambio |
|---|---|
| `feat/seneca-identificadores` | Campos nuevos: `alumno.senecaId`, `criterio.senecaCriterioId`, `actividad.seneca` (grupo, evaluación y los id de actividad creados). Con migración y prueba de copia de seguridad. |
| `feat/seneca-importar-alumnado` | Importar el archivo de alumnado de Séneca y el asistente de emparejamiento (sección 5.1). |
| `feat/seneca-paquete-clase` | Exportar el paquete de una clase: alumnos (`senecaId`), actividades, criterios y notas por criterio. |

## 5. Flujos

### 5.1 Traer alumnado y emparejar (una vez por clase)

1. En Séneca, el docente abre la lista de su grupo (tras la **carga de grupos**, manual §3.2).
2. Panel de la extensión → **«Leer alumnado de esta clase»**. Muestra grupo, materia y número de alumnos
   leídos; el docente confirma y se descarga `seneca-alumnado-<grupo>.json` (nombre, apellidos e
   identificador de Séneca).
3. En EduEval → **«Importar alumnado de Séneca»** para esa clase. Emparejamiento por nombre:

| Resultado | Regla | Qué hace el docente |
|---|---|---|
| Exacto | Apellidos + nombre iguales tras normalizar (mayúsculas, tildes, espacios, guiones, «de/del/la») | Revisa y confirma en bloque |
| Probable | Un único candidato muy parecido (orden de apellidos, nombre compuesto, una letra) | Confirma uno a uno |
| Ambiguo | Dos o más candidatos (homónimos) | Elige a mano |
| Sin pareja en EduEval | Alumno nuevo en Séneca | Crear en EduEval / ignorar |
| Sin pareja en Séneca | Baja o cambio de grupo | Avisar; no se borra nada |

4. Al confirmar se guarda `senecaId` en cada alumno. **Las siguientes veces se empareja por `senecaId`,
   no por nombre**; solo se pregunta por los nuevos o los que desaparecen.

### 5.2 Preparar el cuaderno (una vez por nivel y curso)

El manual (§8.1 y §8.2) obliga a dos decisiones:

- Las categorías que lleven criterios **deben ser diarias**.
- Con media ponderada, la nota del cuaderno y la de criterios **no casan**: los criterios usan media
  aritmética. **Configuración recomendada: una sola categoría cuantitativa, diaria y vigente
  (p. ej. `EDUEVAL`), con peso 100% en el modelo del nivel.**

La extensión **comprueba** y muestra el estado: carga de grupos hecha, categoría existente, modelo del
nivel correcto. Si falta algo, propone crearlo con vista previa. **Se bloquea si el nivel ya tiene notas
y el cambio alteraría pesos** (manual §3.3: cambiar el modelo con notas cambia su peso).

### 5.3 Crear actividades con criterios

**Desajuste de modelos:** en Séneca una actividad recibe **una nota por alumno**, que se aplica a todos
sus criterios. En EduEval una actividad puede dar **notas distintas por criterio** (ítems de rúbrica o
ejercicios vinculados).

| Opción | Cómo | Ventaja | Inconveniente |
|---|---|---|---|
| **A (recomendada)** | Una actividad de Séneca por cada par actividad–criterio: `EXAMEN T1 · DIG.4.1.1` | Fiel a EduEval: cada criterio recibe su nota | Más actividades en Séneca |
| B | Una actividad de Séneca con la nota final y todos los criterios | Menos actividades | Todos los criterios reciben la misma nota |

Antes, **emparejar criterios** una vez: el código de EduEval con la lista que ofrece Séneca (solo
aparecen los de la programación del departamento, manual §4.2 nota 6). Se guarda `senecaCriterioId`. Un
criterio sin pareja **bloquea** sus actividades hasta resolverlo.

Valores por defecto al crear: categoría `EDUEVAL`; «¿Contiene una calificación?» sí; sistema
**«Numérico Abierto (Evaluación del aprendizaje)»** (el único que se relaciona con criterios);
**publicar en PASEN: no**; alumnado: todo el grupo o asignación parcial si en EduEval no todos la tienen.

Vista previa: tabla con cada actividad que se creará (nombre, evaluación, categoría, criterios, fecha,
destinatarios) y las que **ya existen** (por `actividad.seneca`), que no se duplican. Tras grabar, la
extensión vuelve a leer la lista y anota los identificadores creados.

### 5.4 Enviar notas

1. EduEval exporta el paquete de la clase y evaluación.
2. En Séneca, el docente abre **Calificar** de la actividad (o la extensión le guía hasta ella).
3. La extensión comprueba que **grupo, materia, evaluación y actividad** coinciden con el paquete. Si no,
   se detiene.
4. Lee las notas actuales y muestra el **cambio por alumno**:

| Alumno | En Séneca | En EduEval | Acción |
|---|---|---|---|
| … | (vacío) | 7,5 | Escribir |
| … | 6 | 6 | Nada |
| … | 6 | 7 | **Sobrescribir** (desmarcado por defecto) |
| … | 5 | (sin nota / no entregada) | **No tocar** y avisar |

5. El docente confirma. La extensión rellena con coma decimal y resalta las casillas; el docente pulsa
   **Grabar** en Séneca.
6. La extensión vuelve a leer, compara y da un **informe** (escritas, iguales, omitidas, discrepancias).
   No reintenta nada sin preguntar.

Reglas: nunca borra notas ni actividades; «no entregada» o vacío nunca se convierte en 0 sin decisión
expresa; las notas siempre de 0 a 10.

## 6. Una clase cada vez

- Cada paquete contiene **una** combinación grupo + materia + evaluación; la extensión rechaza
  paquetes con más.
- Antes de cada escritura compara la cabecera de la pantalla de Séneca con el paquete.
- No hay modo «todas mis clases»: para otra clase, otro paquete y otra confirmación.

## 7. Riesgos

| Riesgo | Gravedad | Mitigación |
|---|---|---|
| **Las condiciones de uso de Séneca no permitan automatizar** | Alta | Consultar antes (sección 8). Diseño que solo rellena pantallas y deja el último clic al docente. |
| Nota equivocada en un documento oficial | Alta | Vista previa, sin sobrescrituras por defecto, relectura y informe, pruebas en **modo pruebas**. |
| Alumno equivocado (homónimos, cambios de grupo) | Alta | Emparejamiento confirmado una vez y uso de `senecaId`; nunca por posición en la lista. |
| Publicación accidental a familias por PASEN | Media | «Publicar en PASEN» desactivado por defecto y visible en la vista previa. |
| Séneca cambia sus pantallas | Media | Mapa de pantallas versionado; si algo no coincide, se detiene. Mantenimiento cada curso. |
| Ponderación del cuaderno distinta de la de criterios | Media | Configuración de una categoría al 100% (§5.2). |
| Desajuste EduEval (nota por criterio) / Séneca (nota por actividad) | Media | Opción A de §5.3. |
| La sesión caduca a mitad | Baja | Escritura por actividad; el informe indica qué quedó grabado y qué no. |
| Ordenadores del centro con Chrome gestionado | Baja | Puede impedir instalar extensiones; usar el equipo personal o pedirlo a la coordinación TIC. |
| Datos personales en archivos de paquete | Media | Nombre de archivo claro, borrado tras usarlo, sin subir a la nube; aviso en el panel. |

## 8. Condiciones de uso (antes de usarla con datos reales)

1. **Consulta previa:** dirección del centro y, si procede, delegado de protección de datos de la
   Consejería y CAU de Séneca, para confirmar que una extensión que rellena el cuaderno es aceptable.
2. **Solo en el ordenador del propio docente**, con su sesión y su perfil **Profesorado**.
3. **Primero en modo pruebas** (manual, apéndice) durante al menos un ciclo completo: alumnado,
   actividades y notas.
4. **El docente es responsable de lo grabado**: la extensión es una ayuda, no un registro oficial.
   EduEval sigue siendo el registro documental que justifica las notas por criterios.
5. **Uso personal o distribución privada** (instalación sin publicar o lista oculta). Publicarla para
   otros docentes requiere otra revisión.

## 9. Qué debes grabar en Séneca

Todo **en MODO PRUEBAS** (manual, apéndice), con los datos ficticios de ese entorno. Para cada
pantalla necesito:

- un **vídeo** de la pantalla con los clics (sin el inicio de sesión);
- **«Guardar como… → Página web, solo HTML»** en el estado que se indica;
- la **dirección (URL)** de la barra, con cualquier valor tipo token o sesión tachado.

> **No envíes** archivos HAR ni capturas de las herramientas de desarrollo con cookies, ni nada del
> Séneca real con datos de alumnado.

| # | Pantalla (ruta del manual) | Estados que grabar |
|---|---|---|
| 1 | Grupos de alumnos/as (§3.2) | «No existen datos»; tras **Confirmar** la carga; lista con fecha de carga |
| 2 | Lista del alumnado de un grupo (donde se vea cada alumno) | Lista completa; ficha de un alumno. **Clave:** buscar si hay un identificador estable de cada alumno |
| 3 | Cuaderno de clase → Parámetros → Categorías evaluables (§3.3) | Lista; formulario **Nueva categoría** vacío y relleno; tras confirmar |
| 4 | Parámetros → Modelo de calificación | Lista de niveles; **Configurar** con media aritmética y ponderada; tras grabar |
| 5 | Parámetros → Actitud | Estado por defecto (solo para comprobar qué se publica a familias) |
| 6 | Actividades evaluables (§4) | Lista vacía; tras elegir curso/evaluación y **Refrescar**; lista con actividades |
| 7 | Nueva actividad: encabezado (§4.1) | Formulario vacío; desplegables abiertos (Alumnado de, Evaluación, Categoría) |
| 8 | Nueva actividad: cada pestaña (§4.2) | Configuración de la calificación con el sistema desplegado; **Evaluación por competencias** con instrumento y criterios a ambos lados; Planificación; Comunicaciones y avisos; Información adicional; Alumnado destinatario con asignación parcial |
| 9 | Grabar actividad | Mensaje de éxito; mensaje de error (p. ej. sin descripción) |
| 10 | Menú de una actividad (§5) | Calificar / Clonar / Detalle / Eliminar |
| 11 | Calificar (§5) | Lista vacía; con notas decimales escritas antes de grabar; tras grabar; error con un valor no válido (p. ej. 11) |
| 12 | Resumen del cuaderno (§6.1) | Con al menos dos actividades calificadas |
| 13 | Criterios de evaluación del alumnado (§7) | Donde se vean los criterios con nota y los NE |
| 14 | Sesión caducada | El aviso que sale al volver tras un rato inactivo |

Con las grabaciones 1, 2, 6, 7 y 11 ya se puede validar el diseño (alumnado y notas). Las demás son
para crear actividades y preparar el cuaderno.

## 10. Fases propuestas

| Fase | Contenido | Escribe en Séneca |
|---|---|---|
| 0 | Grabaciones y mapa de pantallas; consulta de condiciones de uso | No |
| 1 | Leer alumnado + emparejamiento en EduEval + `senecaId` | No |
| 2 | Comprobar configuración del cuaderno y emparejar criterios | No |
| 3 | Enviar notas a actividades ya existentes | Sí (con confirmación) |
| 4 | Crear actividades con criterios | Sí (con confirmación) |
| 5 | Preparar categoría y modelo de calificación | Sí (con confirmación) |

Las fases 1 y 2 solo leen, así que dan valor sin riesgo mientras se resuelve la consulta de la sección 8.

## 11. Decisiones pendientes

1. Intercambio por archivo (recomendado) o canal directo con la extensión.
2. Opción A (actividad por criterio, recomendada) o B (actividad con nota final) en §5.3.
3. ¿El último clic en **Grabar** lo da siempre el docente o, tras la fase de pruebas, la extensión?
4. Nombre de la categoría única (`EDUEVAL` propuesto).
