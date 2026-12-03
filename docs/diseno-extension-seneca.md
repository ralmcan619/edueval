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

1. En Séneca, el docente abre el **Cuaderno** de su grupo y evaluación (tras la **carga de grupos**,
   manual §3.2). De cada fila se leen nombre, apellidos y `X_ALUMNO` (ver §9 bis).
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

> **Actualización (02/12/2026, ver §9 bis):** en el Séneca actual la ventana de calificar pide una nota
> **por criterio**, así que este desajuste ya no existe y la recomendación pasa a ser una actividad de
> Séneca por actividad de EduEval con notas por criterio. Se conserva el análisis original abajo.

**Desajuste de modelos (según el manual de 2019-2020):** en Séneca una actividad recibe **una nota por
alumno**, que se aplica a todos sus criterios. En EduEval una actividad puede dar **notas distintas por criterio** (ítems de rúbrica o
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
| … | (vacío) | 0 o menor que 1 | **No se puede enviar** (Séneca exige mínimo 1); avisar |

5. El docente confirma. La extensión rellena con coma decimal y resalta las casillas; el docente pulsa
   **Grabar** en Séneca.
6. La extensión vuelve a leer, compara y da un **informe** (escritas, iguales, omitidas, discrepancias).
   No reintenta nada sin preguntar.

Reglas: nunca borra notas ni actividades; «no entregada» o vacío nunca se convierte en una nota sin
decisión expresa; solo se envían notas de **1 a 10** (Séneca rechaza las menores que 1, ver §9 bis), y
una nota menor que 1 nunca se redondea a 1 por su cuenta.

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

## 9 bis. Observaciones en el entorno de formación (02/12/2026)

Lectura de pantallas en el entorno de formación de Séneca (copia del 03/11/2026 con datos personales
ocultos), perfil Profesorado, sin grabar nada. Sustituye a las rutas del manual donde no coinciden.

### Acceso y navegación

| Aspecto | Observado | Consecuencia para la extensión |
|---|---|---|
| Entrada al modo pruebas | Portal de Séneca → «Acceso Séneca Formación». Logotipo «FOR» y perfil `SENETOM01F…` | Comprobar el logotipo «FOR» o la ruta `/formacion/` para saber en qué entorno se está |
| Direcciones | `…/senecaforv2/nav/<código>`: el código cambia en cada pantalla | No se puede ir a una pantalla por dirección: hay que navegar por el menú |
| Formularios | Un único `FORMULARIO` (POST) con `CHECKSUM_` y `CODIGO_VERIFICACION_PAGINA` | Confirma que solo se debe rellenar la pantalla y dejar que Séneca la envíe |
| Tablas | Identificadores generados (`Gen_Id_000002`) | Localizar tablas por el texto de sus encabezados |
| Desplegables | Al cambiar uno, Séneca recarga la pantalla (puede tardar) | Esperar a que termine la recarga antes del siguiente paso |

### Rutas de menú actuales

| Manual (2019-2020) | Ahora |
|---|---|
| Alumnado → Alumnado → Seguimiento académico → Mis alumnos y alumnas → Grupos de alumnos/as | Alumnado → Alumnado → **Mis alumnos y alumnas → Grupos de alumnos/as** |
| Alumnado → Seguimiento académico → Cuaderno de clase | Alumnado → Alumnado → **Cuaderno de clase** → Parámetros / Actividades / Cuaderno / **Calificar actividad criterial** (nueva) |
| Parámetros: Categorías evaluables / Modelo de calificación / Actitud | **Categoría / Modelo de calificación / Información a familias** |
| Pestaña «Evaluación por competencias» | **«Evaluación criterial»** |

### Pantallas leídas

| Pantalla | Resultado |
|---|---|
| Grupos de alumnos/as | 7 grupos cargados (18/09/2026). Columnas: Alumnado de, Descripción personalizada, Materia, Actividad, Fecha de creación |
| Mis alumnos y alumnas | Al elegir curso se queda cargando (>20 s, dos intentos). **No usarla**: el alumnado se lee del Cuaderno |
| Cuaderno | Filtros `C_ANNO`, `X_GRUALUPROMAT` (grupo, 8 cifras), `X_CONVCENTRO` (evaluación, 7 cifras), `X_CATACTEVA` (categoría) y botón Refrescar. Una fila por alumno |
| Actividades | Filtros iguales + Refrescar. Botones **Nueva** y **Generación de actividades** (creación en bloque, por estudiar) |
| Nueva actividad | Campos `X_GRUALUPROMAT`, `X_CONVCENTRO`, `X_CATACTEVA` (categoría), `D_ACTEVA` (descripción), **`S_ACTEVA` (descripción corta, nueva)**, `T_DETALLE`, `L_CHECK`, `L_CAL`, `X_SISTCAL` (sistema de calificación) |
| Evaluación criterial | Dos listas dobles: competencias específicas (`X_COMESPLOMLOE_CAN/SEL`, códigos de 4 cifras, p. ej. DIG.4.1–4.4) y, filtrados por ellas, criterios (`X_CRIEVACOMBAS_CAN/SEL`). Alumnado destinatario: `X_MATRICULA_CAN/SEL` |
| Parámetros → Categoría | **Sin categorías** en este cuaderno: no se puede crear ninguna actividad hasta definir una |

### Identificador del alumnado (resuelto)

Cada fila del Cuaderno lleva campos ocultos por alumno:

| Campo | Forma | Uso |
|---|---|---|
| `X_ALUMNO_n` | número de 7 cifras, único en el grupo | **Identificador del alumno: es el `senecaId` que se guarda en EduEval** |
| `X_MATRICULA_n` | número de 8 cifras | Matrícula del curso; es el que usa «Alumnado destinatario». Cambia cada curso |
| `L_LOMLOE_n` | S / N | Si el alumno se evalúa por LOMLOE |

Comprobado: ambos valores son idénticos tras salir de la pantalla y volver a entrar. `n` es solo la
posición en la lista y **no** sirve como identificador. El nombre visible se lee de la fila (nombre y
apellidos en líneas separadas).

### Prueba de escritura en formación (categoría y actividad)

Con permiso del docente se grabó en el entorno de formación, en 4º ESO / DIG, 1ª Evaluación:

1. **Categoría `EDUEVAL`** (Parámetros → Categoría → «Nueva categoría» → «Aceptar»). Campos:
   `D_CATACTEVA` (descripción, máx. 50), `C_CATACTEVA` (abreviatura, máx. 10), `L_DIARIA`
   (**por defecto «No»: hay que marcar «Sí»**), `N_ORDENPRE` (orden, máx. 4), `L_VIGENTE` (por defecto
   «Sí»). Tras «Aceptar» el formulario vuelve en blanco sin mensaje: **no pulsar otra vez** (duplicaría);
   comprobar en la lista con «Volver».
2. **Actividad `PRUEBA EDUEVAL`** (Actividades → «Nueva» → ✓). Observado:
   - Al elegir la categoría, el único sistema ofrecido es **«Numérico abierto (Evaluación Criterial)»**:
     «cualquier valor numérico entre 0 y 10 con hasta dos cifras decimales».
   - **`S_ACTEVA` (descripción corta) admite solo 14 caracteres.**
   - El instrumento se elige en «Trazabilidad» (`X_INSEVACOMBAS`), con una lista fija de instrumentos.
   - Comunicaciones: `L_MOSTRAR` (mostrar a familias) y `L_PUBLICAR_NOTA` vienen **desmarcados**;
     agenda «Ninguna agenda».
   - Alumnado destinatario: por defecto todo el grupo (`L_AFECTA_TODOS` desmarcado = sin asignación
     parcial).
   - Fechas por defecto: las de la evaluación (01/10/2026–22/12/2026).
   - Tras grabar vuelve a la lista sin mensaje y con filtros vacíos; se comprueba con Refrescar.
3. Lista de actividades: columnas Categoría, ¿Diaria?, Actividad, Descripción corta, Fecha inicio, Fecha
   fin, Mostrar a familia, Publicar nota. **No muestra un identificador de la actividad**: hay que
   reconocerla por grupo + evaluación + descripción. Menú de la fila: Detalle, Clonar actividad,
   **Calificar**, Eliminar, Clonar actividad al año actual.

### Pantalla Calificar (leída, sin poner notas)

- Es el Cuaderno con una columna para la actividad (`MODO=CALIFICAR`); el identificador de la
  actividad (`X_ACTEVA`) es un código cifrado de 54 caracteres, que no sirve como referencia estable.
- Cada alumno tiene un botón «Calificar» que abre la ventana **«Editar Calificación»**.
- **La ventana pide una nota por cada criterio de la actividad**, no una nota global: por criterio, una
  casilla numérica y la rúbrica LOMLOE de cinco niveles (1–2,9 · 3–4,9 · 5–6,9 · 7–8,9 · 9–10).
- Incluye desplegable y flechas para pasar de alumno en alumno, y los botones **«Guardar y continuar»**
  y **«Salir»** (este cierra sin grabar).

**Consecuencia para §5.3:** el desajuste previsto no existe en la versión actual. Una sola actividad
de Séneca con varios criterios admite **notas distintas por criterio**, igual que EduEval. Se propone
cambiar la recomendación a **una actividad de Séneca por actividad de EduEval, con todos sus criterios
y la nota de cada criterio** (la antigua opción B, ahora sin su inconveniente).

### Nota de prueba (grabada en formación)

Se grabó **7,5 en DIG.4.1.1** al primer alumno ficticio de la actividad PRUEBA EDUEVAL:

| Prueba | Resultado |
|---|---|
| Escribir `11` y salir de la casilla | Rechazo inmediato: «Datos erróneos: El campo 'nota' excede del valor máximo». No se grabó |
| Atributos de la casilla | `type=number`, `min=1`, `max=10`, `step=1`. **Ojo: mínimo 1, aunque el sistema dice «entre 0 y 10»**; probar el 0 antes de enviar ceros |
| Escribir `7,5` | Aceptado: muestra «7,5», valor interno `7.5`. El navegador lo marca como no válido por `step=1`, pero Séneca no se queja y lo graba |
| Rúbrica | Al escribir la nota se marca sola el nivel correspondiente (7–8,9) |
| «Guardar y continuar» | Graba **sin mensaje** y pasa al siguiente alumno de la lista con la casilla vacía |
| «Salir» | Cierra sin grabar al alumno que esté abierto |
| Tabla después | La celda cambia el «+» por un lápiz y una etiqueta con la nota **con punto** («7.5») |

Consecuencias para la extensión:

- Escribir la nota en la casilla numérica (con coma) y dejar que Séneca marque el nivel.
- Usar «Guardar y continuar» alumno a alumno, comprobando antes de escribir que el nombre del
  desplegable de la ventana es el alumno esperado (el orden puede no coincidir con EduEval).
- Al leer notas existentes de la tabla, interpretar el punto como separador decimal.
- Verificar al final leyendo las etiquetas de la tabla, porque grabar no da mensaje.

### Nota mínima (probado en formación, sin grabar)

| Valor escrito | Resultado |
|---|---|
| `0` | Rechazado: «Datos erróneos: El campo 'nota' es inferior al valor mínimo» |
| `0,5` | Rechazado con el mismo aviso |
| `1` | Aceptado; marca el nivel 1–2,9 |

**Séneca no admite notas por debajo de 1 en el sistema «Numérico abierto (Evaluación Criterial)»**,
aunque su descripción diga «entre 0 y 10». Coincide con la rúbrica, cuyo nivel más bajo es 1–2,9.

Consecuencia para la extensión (§5.4): una nota de EduEval menor que 1 (incluido el 0) **no se envía**.
La vista previa la muestra como «No se puede enviar: Séneca exige un mínimo de 1» y el informe final la
lista, para que el docente decida qué grabar a mano. La extensión **nunca la convierte en 1 por su
cuenta**, porque eso cambiaría la nota.

Otro dato: una dirección `…/nav/<código>` de una pantalla anterior siguió funcionando en una pestaña
nueva mientras duraba la sesión. Aun así, la extensión no debe depender de ellas.

### Pendiente de ver

- Cómo se borra o corrige una nota (hay un botón «Eliminar Nota» junto a la casilla).
- «Calificar actividad criterial» y «Generación de actividades».
- Pestaña «Modelo de calificación» y si hace falta configurarla para la nota propuesta.
- La pantalla «Mis alumnos y alumnas» no cargó; no es necesaria.

### Criterios en «Nueva actividad» (Séneca real, 03/12/2026, sin grabar nada)

Comprobado en Actividades → Nueva, 4º ESO / DIG, sin pulsar ✓:

| Paso | Observado |
|---|---|
| Al abrir | Solo `X_GRUALUPROMAT` tiene opciones; el año es un texto (`<span id="D_ANNO">2026/2027</span>`), no `C_ANNO` |
| Grupo → evaluación → categoría | Se rellenan los desplegables siguientes. Opción de categoría con valor `id\|N` |
| Sistema `X_SISTCAL` = 834 «Numérico abierto (Evaluación Criterial)» | Aparecen las competencias en `X_COMESPLOMLOE_CAN` (valor numérico, texto `DIG.4.1.Identificar…`) |
| Botón «pasar todas» (`pasarTodosCompetenciasCan()`) | Séneca carga los criterios en `X_CRIEVACOMBAS_CAN`: valor numérico (p. ej. 15562), texto `DIG.4.1.1.Conectar…` |

El identificador del criterio (15562…) es el que se guarda en EduEval (`criterio.seneca.criterioId`).
Los códigos de Séneca coinciden con los de EduEval, así que el emparejamiento es casi automático.

### Calificar y Nueva actividad (Séneca Formación, 03/12/2026, sin grabar nada)

Lista de actividades (Actividades, filtros grupo + evaluación + Refrescar):
- Tabla con cabeceras Categoría, ¿Diaria?, Actividad, Descripción corta, Fecha inicio, Fecha fin,
  Mostrar a familia, Publicar nota. Celdas con `showOpciones(n)`; el menú `#menuContainer` ofrece
  Detalle, Clonar actividad, Calificar, Eliminar, Clonar al año actual (`onMenuItemAction`).
- «Nueva» → `cuerpo.nueva()`; «Volver» → `cuerpo.volver()` y conserva los filtros.
- «Refrescar» es un botón (`onclick="javascript:refrescar()"`), no un enlace. Si el grupo no tiene
  actividades en esa evaluación, Séneca no dibuja la tabla.

Calificar (MODO=CALIFICAR):
- Una fila por alumno; ocultos por fila `X_ALUMNO_n` (7 cifras = senecaId), `X_MATRICULA_n`,
  `L_CERRADA_n`, `L_LOMLOE_n`…
- Botón por alumno `button[data-modalalumnotarea]` (9 cifras, propio de alumno+actividad); icono `fa-plus`
  si no hay nota, lápiz si la hay.
- Ventana «Editar Calificación» (`.modal` dinámica):
  - desplegable de alumnado: value = data-modalalumnotarea, en el mismo orden que la tabla;
  - oculto `X_NOTACTEVA` = data-modalalumnotarea del alumno abierto → comprobación segura del alumno;
  - oculto `X_ACTEVA` = identificador numérico de la actividad (8 cifras) → vínculo estable;
  - una casilla por criterio: `input[type=number]` con `X_CRIEVACOMBAS_<criterioId>` en el atributo
    **id** (no en `name`; comprobado en el Séneca real) (min 1, max 10), más un texto `C_NIVLOMLOE` y
    radios `M_RUBRICA_X_CRIEVACOMBAS_<criterioId>`; el criterioId es el que guarda EduEval;
  - «Guardar y continuar» → `validarCampoNotaModal('SIGUIENTE', …)`; «Salir» → `refrescar()`;
    «Cerrar Modal» cierra sin grabar; botón `limpiarCampo(this)` junto a la casilla.

Nueva actividad:
- Campos `X_GRUALUPROMAT`, `X_CONVCENTRO`, `X_CATACTEVA` (valor `id|S` en formación, `id|N` en real),
  `D_ACTEVA` (máx. 50), `S_ACTEVA` (máx. 14), `T_DETALLE`, `L_CHECK`, `L_CAL` (marcada), `X_SISTCAL`,
  `X_INSEVACOMBAS` (instrumento, 41 opciones fijas), listas dobles de competencias y criterios
  (`pasarCriteriosCan()` pasa los seleccionados), `F_INICIO`/`F_FIN`, `L_MOSTRAR`, `L_PUBLICAR_NOTA`
  (desmarcados), `L_AFECTA_TODOS`, `X_MATRICULA_CAN/SEL`.
- Los desplegables recargan con `onchange="return valDat(...)"`.
- Grabar: «Aceptar» → `cuerpo.aceptar()`; vuelve a la lista sin mensaje.

## 10. Fases propuestas

> **Estado (03/12/2026):** fase 1 terminada (v2.31–2.32, extensión 0.1). Fase 2 implementada en v2.33 y
> extensión 0.2: lectura de criterios y configuración desde «Nueva actividad» y asistente «Criterios de
> Séneca» en EduEval. Fases 3 y 4 en v2.35 y extensión 0.3: EduEval prepara la nota de cada criterio por
> actividad (sin nombres) y la extensión crea las actividades que faltan y graba las notas tras una única
> confirmación del docente, comprobando el alumno en cada ventana. Probado en el Séneca real el
> 03/12/2026 con la extensión 0.3.4: una actividad creada y 60 notas por criterio (20 alumnos) grabadas.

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
