// Comprobaciones automáticas de EduEval (no modifican datos reales: usan un perfil de navegador temporal).
// Uso: node tests/comprobar.js   (requiere Node 18+ y Playwright: npm i -g playwright && npx playwright install chromium)
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { chromium } = require('playwright');
const RAIZ = path.resolve(__dirname, '..');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

let fallos = 0;
const ok = (cond, nombre, detalle = '') => { console.log(`${cond ? 'OK   ' : 'FALLO'} ${nombre}${!cond && detalle ? ' -> ' + detalle : ''}`); if (!cond) fallos++; };
const casi = (a, b) => typeof a === 'number' && Math.abs(a - b) < 0.005;

function comprobacionesEstaticas() {
  const html = fs.readFileSync(path.join(RAIZ, 'index.html'), 'utf8'); // el navegador convierte CRLF en LF antes de calcular el hash
  const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => crypto.createHash('sha256').update(m[1].replace(/\r\n?/g, '\n'), 'utf8').digest('base64'));
  const csp = (html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/) || [])[1] || '';
  const cabeceras = fs.readFileSync(path.join(RAIZ, '_headers'), 'utf8');
  hashes.forEach((h, i) => {
    ok(csp.includes(`'sha256-${h}'`), `CSP de index.html autoriza el script en línea ${i + 1}`);
    ok(cabeceras.includes(`'sha256-${h}'`), `CSP de _headers autoriza el script en línea ${i + 1}`);
  });
}

async function comprobacionesNavegador() {
  const servidor = http.createServer((req, res) => {
    const ruta = path.join(RAIZ, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
    if (!ruta.startsWith(RAIZ) || !fs.existsSync(ruta) || fs.statSync(ruta).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TIPOS[path.extname(ruta)] || 'application/octet-stream' }); fs.createReadStream(ruta).pipe(res);
  }).listen(0);
  const url = `http://localhost:${servidor.address().port}/index.html`;
  const navegador = await chromium.launch();
  try {
    const pagina = await navegador.newPage();
    const errores = [];
    pagina.on('console', m => { if (m.type() === 'error') errores.push(m.text()); });
    pagina.on('pageerror', e => errores.push(e.message));
    await pagina.goto(url);
    await pagina.waitForSelector('#modal-cifrado-local:not(.hidden)', { timeout: 15000 });
    await pagina.fill('#cifrado-local-clave', 'prueba-123456'); await pagina.fill('#cifrado-local-confirmacion', 'prueba-123456');
    await pagina.click('#cifrado-local-submit');
    await pagina.waitForSelector('#modal-cifrado-local.hidden', { state: 'attached', timeout: 20000 });
    ok(errores.filter(e => /Content Security Policy|Refused/i.test(e)).length === 0, 'La página carga sin bloqueos de la CSP', errores.join(' | '));
    ok(errores.length === 0, 'La página carga sin errores en consola', errores.join(' | '));
    const textos = await pagina.evaluate(() => ({ menu: document.querySelector('aside')?.innerText || '', acerca: document.getElementById('modal-acerca')?.textContent || '' }));
    ok(!/prueba/i.test(textos.menu) && !/versi[oó]n de prueba/i.test(textos.acerca), 'Ni el menú lateral ni «Acerca de» hablan de versión de pruebas', (textos.menu.match(/.{0,40}prueba.{0,40}/i) || textos.acerca.match(/.{0,40}de prueba.{0,40}/i) || [''])[0]);

    const r = await pagina.evaluate(() => {
      const out = {};
      // Rúbricas antiguas 0-3: su cálculo no cambia (compatibilidad).
      const antigua = [{ id: 'r1', niveles: [{ puntos: 0 }, { puntos: 1 }, { puntos: 2 }, { puntos: 3 }] }];
      out.antiguaNivel1 = calcularNotaActividad(antigua, { r1: 1 });
      // Plantilla por defecto del editor
      tempRubricaEditorState = [];
      const act = { id: 'act-test', materiaId: appState.materias[0]?.id, titulo: 'Prueba', rubrica: [] };
      appState.actividades.push(act);
      document.getElementById('rubrica-actividad-id').value = act.id;
      addCriterioRubrica();
      const item = tempRubricaEditorState[0];
      out.niveles = item.niveles.map(n => ({ desc: n.desc, nota: calcularNotaActividad([item], { [item.id]: n.puntos }) }));
      out.teclaPuntos03 = nivelesUsanTeclaPorPuntos([{ puntos: 0 }, { puntos: 1 }, { puntos: 2 }, { puntos: 3 }]);
      out.teclaPuntosNueva = nivelesUsanTeclaPorPuntos(item.niveles);
      out.textoEditor = document.getElementById('lista-criterios-rubrica-editor').textContent.replace(/\s+/g, ' ');
      return out;
    });
    ok(casi(r.antiguaNivel1, 3.33), 'Rúbrica antigua 0-3: nivel 1 sigue valiendo 3,33 (no se tocan rúbricas existentes)', String(r.antiguaNivel1));
    const nota = d => (r.niveles.find(n => n.desc === d) || {}).nota;
    ok(casi(nota('Insuficiente'), 0), 'Plantilla nueva: Insuficiente = 0', String(nota('Insuficiente')));
    ok(casi(nota('Suficiente'), 5), 'Plantilla nueva: Suficiente = 5', String(nota('Suficiente')));
    ok(casi(nota('Notable'), 7.5), 'Plantilla nueva: Notable = 7,5', String(nota('Notable')));
    ok(casi(nota('Excelente'), 10), 'Plantilla nueva: Excelente = 10', String(nota('Excelente')));
    ok(r.teclaPuntos03 === true, 'Corrector: en rúbricas 0-3 la tecla sigue siendo la puntuación');
    ok(r.teclaPuntosNueva === false, 'Corrector: en la plantilla 0/5/7,5/10 la tecla es la posición (1-4)');
    ok(/Equivale a 5,00 \/ 10/.test(r.textoEditor) && /Equivale a 7,50 \/ 10/.test(r.textoEditor), 'El editor muestra la nota equivalente de cada nivel', r.textoEditor.slice(0, 300));

    // ===== Pesos por ítem de rúbrica (v2.26) =====
    const w = await pagina.evaluate(async () => {
      const o = {};
      const nv = [{ puntos: 0, desc: 'I' }, { puntos: 5, desc: 'S' }, { puntos: 7.5, desc: 'N' }, { puntos: 10, desc: 'E' }];
      const mat = appState.materias[0].id;
      // Rúbrica antigua sin pesos: nota de actividad igual que antes (ítems 0-3 y 0-1; 2 y 1 puntos -> (2+1)/(3+1)*10 = 7,5)
      o.antigua = calcularNotaActividad([{ id: 'a', niveles: [{ puntos: 0 }, { puntos: 3 }] }, { id: 'b', niveles: [{ puntos: 0 }, { puntos: 1 }] }], { a: 2, b: 1 });
      // Ejemplo del diseño: ítems 30/50/20; el 1 evalúa A y B, los demás solo A; notas 10, 5, 0
      const rub = [
        { id: 'i1', peso: 30, criteriosOficialesIds: ['A', 'B'], niveles: nv },
        { id: 'i2', peso: 50, criteriosOficialesIds: ['A'], niveles: nv },
        { id: 'i3', peso: 20, criteriosOficialesIds: ['A'], niveles: nv }];
      o.actividad = calcularNotaActividad(rub, { i1: 10, i2: 5, i3: 0 });
      o.parcial = calcularNotaActividad(rub, { i1: 10, i2: 5 });
      const prep = (acts, evs) => { appState.actividades = acts; appState.evaluaciones = evs; };
      const act = (id, rubrica) => ({ id, materiaId: mat, titulo: id, tipo: 'actividad', trimestre: '1', rubrica });
      const ev = (id, actId, p) => ({ id, actividadId: actId, alumnoId: 'S', puntuaciones: p, notaFinal: 5 });
      prep([act('X1', rub)], [ev('e1', 'X1', { i1: 10, i2: 5, i3: 0 })]);
      let n = calcularNotasCriteriosAlumno('S', mat, '');
      o.A = n.A?.media; o.B = n.B?.media;
      const rub2 = JSON.parse(JSON.stringify(rub)); rub2[0].pesosCriterios = { A: 20, B: 10 };
      prep([act('X1', rub2)], [ev('e1', 'X1', { i1: 10, i2: 5, i3: 0 })]);
      n = calcularNotasCriteriosAlumno('S', mat, ''); o.Aexpl = n.A?.media; o.Bexpl = n.B?.media;
      // Entre actividades: A vale 10 en X1 (nota 10) y 90 en X2 (nota 0) -> 1,0
      const r1 = [{ id: 'p', peso: 10, criteriosOficialesIds: ['A'], niveles: nv }, { id: 'q', peso: 90, criteriosOficialesIds: [], niveles: nv }];
      const r2 = [{ id: 'p', peso: 90, criteriosOficialesIds: ['A'], niveles: nv }, { id: 'q', peso: 10, criteriosOficialesIds: [], niveles: nv }];
      prep([act('X1', r1), act('X2', r2)], [ev('e1', 'X1', { p: 10, q: 10 }), ev('e2', 'X2', { p: 0, q: 0 })]);
      o.entreActividades = calcularNotasCriteriosAlumno('S', mat, '').A?.media;
      // Copia con un ítem que ya no existe en la rúbrica actual: se calcula con la copia (todo o nada)
      const viejo = [{ id: 'z', criteriosOficialesIds: ['A'], niveles: [{ puntos: 0 }, { puntos: 3 }] }];
      o.copiaIntacta = rubricaParaCalculo({ rubricaSnapshot: viejo }, act('X1', rub)) === viejo;
      // Validación del editor
      o.errTotal = validarPesosRubrica([{ id: 'a', peso: 60 }, { id: 'b', peso: 30 }]);
      o.errReparto = validarPesosRubrica([{ id: 'a', peso: 100, criteriosOficialesIds: ['A', 'B'], pesosCriterios: { A: 60 } }]);
      o.okReparto = validarPesosRubrica([{ id: 'a', peso: 100, criteriosOficialesIds: ['A', 'B'], pesosCriterios: { A: 60, B: 40 } }]);
      // Guardar pesos nuevos recalcula la nota guardada y crea un punto de restauración
      const rubAntigua = [{ id: 'm', criteriosOficialesIds: [], niveles: [{ puntos: 0 }, { puntos: 3 }] }, { id: 'k', criteriosOficialesIds: [], niveles: [{ puntos: 0 }, { puntos: 1 }] }];
      prep([act('X9', rubAntigua)], [{ id: 'e9', actividadId: 'X9', alumnoId: 'S', puntuaciones: { m: 3, k: 0 }, notaFinal: 7.5, rubricaSnapshot: JSON.parse(JSON.stringify(rubAntigua)) }]);
      abrirEditorRubrica('X9');
      o.prefill = tempRubricaEditorState.map(i => Math.round(i.peso * 100) / 100);
      o.textoEditor = document.getElementById('lista-criterios-rubrica-editor').textContent.replace(/\s+/g, ' ');
      const puntosAntes = obtenerPuntosRestauracion().length;
      repartirPesosRubrica('igual');
      await guardarRubricaActividad();
      o.notaTrasPesos = appState.evaluaciones[0].notaFinal;
      o.puntoRestauracion = obtenerPuntosRestauracion().length > puntosAntes || obtenerPuntosRestauracion()[0]?.motivo === 'Antes de cambiar los pesos de la rúbrica';
      o.pesosGuardados = appState.actividades[0].rubrica.map(i => i.peso);
      return o;
    });
    ok(casi(w.antigua, 7.5), 'Pesos: rúbrica sin pesos calcula la actividad como antes (7,5)', String(w.antigua));
    ok(casi(w.actividad, 5.5), 'Pesos: nota de actividad 30/50/20 con notas 10/5/0 = 5,5', String(w.actividad));
    ok(casi(w.parcial, 6.88), 'Pesos: corrección parcial se calcula sobre los ítems evaluados (6,88)', String(w.parcial));
    ok(casi(w.A, 4.71) && casi(w.B, 10), 'Pesos: reparto igual entre criterios -> A 4,71 y B 10', `${w.A} ${w.B}`);
    ok(casi(w.Aexpl, 5) && casi(w.Bexpl, 10), 'Pesos: reparto indicado A 20 / B 10 -> A 5,00 y B 10', `${w.Aexpl} ${w.Bexpl}`);
    ok(casi(w.entreActividades, 1), 'Pesos: entre actividades se pondera por lo que vale el criterio (1,0)', String(w.entreActividades));
    ok(w.copiaIntacta === true, 'Pesos: si falta un ítem en la rúbrica actual, se usa la copia guardada');
    ok(/suman 90/.test(w.errTotal || ''), 'Pesos: no se guarda si no suman 100', String(w.errTotal));
    ok(/rellena el reparto/.test(w.errReparto || ''), 'Pesos: reparto entre criterios incompleto no se guarda', String(w.errReparto));
    ok(w.okReparto === null, 'Pesos: reparto completo que cuadra se acepta', String(w.okReparto));
    ok(JSON.stringify(w.prefill) === '[75,25]', 'Pesos: el editor propone para rúbricas antiguas los pesos equivalentes (75/25)', JSON.stringify(w.prefill));
    ok(/Pesos de los ítems: 100 % de 100 %/.test(w.textoEditor), 'Pesos: el editor muestra el total', w.textoEditor.slice(0, 200));
    ok(casi(w.notaTrasPesos, 5) && w.puntoRestauracion, 'Pesos: al guardar 50/50 se recalcula la nota guardada (7,5 -> 5) con punto de restauración', `${w.notaTrasPesos} ${w.puntoRestauracion}`);
    ok(JSON.stringify(w.pesosGuardados) === '[50,50]', 'Pesos: se guardan en la rúbrica', JSON.stringify(w.pesosGuardados));

    // ===== Exámenes: nota por criterio ponderada por los puntos de cada ejercicio (v2.30) =====
    const x = await pagina.evaluate(() => {
      const o = {};
      const mat = appState.materias[0].id;
      const nv = [{ puntos: 0 }, { puntos: 10 }];
      const examen = (id, ejercicios, extra = {}) => ({ id, materiaId: mat, titulo: id, tipo: 'examen', trimestre: '1', ejercicios, ...extra });
      const evEx = (id, act, notas, extra = {}) => ({ id, actividadId: act.id, alumnoId: 'S', examenSnapshot: JSON.parse(JSON.stringify(act.ejercicios)), puntuacionesEjercicios: notas, escalaPuntuacionEjercicios: 10, ...extra });
      const tarea = (id, cid) => ({ id, materiaId: mat, titulo: id, tipo: 'actividad', trimestre: '1', rubrica: [{ id: 'u', peso: 100, criteriosOficialesIds: [cid], niveles: nv }] });
      const evT = (id, actId, p) => ({ id, actividadId: actId, alumnoId: 'S', puntuaciones: { u: p }, notaFinal: p });
      const prep = (acts, evs) => { appState.actividades = acts; appState.evaluaciones = evs; return calcularNotasCriteriosAlumno('S', mat, ''); };
      // Caso del fallo: 1 punto con 10 y 9 puntos con 0 -> examen 1,00 y criterio 1,00 (antes 5,00)
      const E1 = examen('E1', [{ id: 'j1', maxPuntos: 1, criteriosIds: ['A'] }, { id: 'j2', maxPuntos: 9, criteriosIds: ['A'] }]);
      o.notaE1 = calcularResultadoExamen(E1.ejercicios, { j1: 10, j2: 0 }).notaFinal;
      o.A1 = prep([E1], [evEx('x1', E1, { j1: 10, j2: 0 })]).A?.media;
      // Ejercicio con dos criterios: 4 puntos (A y B) con 10 y 6 puntos (B) con 5 -> A 10 (peso 20), B 6,25 (peso 80)
      const E2 = examen('E2', [{ id: 'k1', maxPuntos: 4, criteriosIds: ['A', 'B'] }, { id: 'k2', maxPuntos: 6, criteriosIds: ['B'] }]);
      let n = prep([E2], [evEx('x2', E2, { k1: 10, k2: 5 })]);
      o.A2 = n.A?.media; o.B2 = n.B?.media;
      o.pesoEvidenciaA = n.A?.detalleEvidencias?.[0]?.peso;
      // Combinado con una tarea donde A vale 100 % y saca 0: (10·20 + 0·100) / 120 = 1,67
      o.A2tarea = prep([E2, tarea('T1', 'A')], [evEx('x2', E2, { k1: 10, k2: 5 }), evT('t1', 'T1', 0)]).A?.media;
      // Corrección parcial: el peso se calcula sobre los puntos de todo el examen (B solo vale 20 con k1 corregido)
      const parcial = calcularResultadoExamen(E2.ejercicios, { k1: 10, k2: null });
      o.pesoParcialB = parcial.detalleCriterios.get('B')?.peso;
      // Nota global con 4 criterios: 25 % a cada uno. Con una tarea de A (100 %) con 4: (7·25 + 4·100) / 125 = 4,6
      const G = examen('G', [{ id: 'g', enunciado: 'Nota global del examen', maxPuntos: 10, criteriosIds: ['A', 'B', 'C', 'D'] }], { modoCalificacion: 'global' });
      n = prep([G, tarea('T1', 'A')], [evEx('xg', G, { g: 7 }), evT('t1', 'T1', 4)]);
      o.Aglobal = n.A?.media; o.Bglobal = n.B?.media;
      // Recuperación: compara la nota ponderada del examen (1,00), no la media simple (5,00)
      const R = examen('R', E1.ejercicios, { esRecuperacion: true });
      n = prep([R, tarea('T1', 'A')], [evEx('xr', R, { j1: 10, j2: 0 }), evT('t1', 'T1', 0)]);
      o.recMejor = n.A?.mejorRecuperacion; o.recA = n.A?.media;
      // Nota final importada sin detalle (Classroom): todos los ejercicios con esa nota -> criterio 6
      o.soloFinal = prep([E2], [evEx('xs', E2, {}, { notaSoloFinal: true, notaFinal: 6 })]).A?.media;
      return o;
    });
    ok(casi(x.notaE1, 1) && casi(x.A1, 1), 'Examen: ejercicio de 1 punto con 10 y de 9 con 0 -> examen 1,00 y criterio 1,00', `${x.notaE1} ${x.A1}`);
    ok(casi(x.A2, 10) && casi(x.B2, 6.25), 'Examen: ejercicio con dos criterios reparte sus puntos -> A 10 y B 6,25', `${x.A2} ${x.B2}`);
    ok(casi(x.pesoEvidenciaA, 20), 'Examen: el detalle de evidencias muestra el peso del ejercicio en el criterio (20)', String(x.pesoEvidenciaA));
    ok(casi(x.A2tarea, 1.67), 'Examen: entre actividades pesa lo que vale el criterio en el examen (1,67)', String(x.A2tarea));
    ok(casi(x.pesoParcialB, 20), 'Examen: corrección parcial, el peso se cuenta sobre los puntos de todo el examen', String(x.pesoParcialB));
    ok(casi(x.Aglobal, 4.6) && casi(x.Bglobal, 7), 'Examen de nota global: 25 % a cada uno de sus 4 criterios (A 4,60)', `${x.Aglobal} ${x.Bglobal}`);
    ok(casi(x.recMejor, 1) && casi(x.recA, 1), 'Examen de recuperación: usa la nota ponderada por puntos (1,00)', `${x.recMejor} ${x.recA}`);
    ok(casi(x.soloFinal, 6), 'Examen con nota final importada sin detalle: el criterio toma esa nota', String(x.soloFinal));

    // ===== Importar rúbrica desde CSV o JSON (v2.27) =====
    await pagina.evaluate(() => {
      const mat = appState.materias[0].id;
      appState.criterios = [
        { id: 'cA', codigo: 'DIG.4.1.1', materiaId: mat, enunciado: 'Criterio A' },
        { id: 'cB', codigo: 'DIG.4.2.1', materiaId: mat, enunciado: 'Criterio B' },
        { id: 'cI', codigo: 'OLD.1', materiaId: mat, enunciado: 'Inactivo', estado: 'inactivo' }];
      appState.actividades = [{ id: 'IMP', materiaId: mat, titulo: 'Importada', tipo: 'actividad', trimestre: '1', rubrica: [] }];
      appState.evaluaciones = [];
      window.__xss = 0;
      abrirEditorRubrica('IMP'); abrirPanelImportarRubrica();
    });
    const subir = async (name, buffer) => {
      await pagina.evaluate(() => { document.getElementById('preview-importar-rubrica').innerHTML = ''; });
      await pagina.setInputFiles('#file-importar-rubrica', { name, mimeType: 'application/octet-stream', buffer });
      await pagina.waitForFunction(() => document.getElementById('preview-importar-rubrica').textContent.trim() !== '');
      return pagina.evaluate(() => ({ texto: document.getElementById('preview-importar-rubrica').textContent.replace(/\s+/g, ' '), bloqueado: document.getElementById('btn-cargar-importar-rubrica').disabled }));
    };
    const csvValido = '﻿# comentario; se ignora\r\nÍtem;Peso (%);Criterios;Nivel 1 · puntos;Nivel 1 · descriptor;Nivel 2 · puntos;Nivel 2 · descriptor;Nivel 3 · puntos;Nivel 3 · descriptor\r\n' +
      'Análisis;30;DIG.4.1.1 (20), XYZ.9 (10);0;"Mal;\r\nmuy mal";5;Bien;10;"<img src=x onerror=""window.__xss=1"">"\r\n' +
      'Desarrollo;50,5;dig.4.2.1;0;Mal;5;Bien;10;Muy bien\r\n' +
      'Presentación;19.5;;0;Mal;5;Bien;10;Muy bien\r\n';
    let p = await subir('rubrica.csv', Buffer.from(csvValido, 'utf8'));
    ok(!p.bloqueado && /XYZ\.9 no existe en esta materia/.test(p.texto), 'Importar CSV: válido, avisa del criterio que no existe', p.texto.slice(0, 300));
    const imp = await pagina.evaluate(async () => {
      await cargarImportacionRubricaEnEditor();
      return { rub: JSON.parse(JSON.stringify(tempRubricaEditorState)), imgs: document.querySelectorAll('#lista-criterios-rubrica-editor img').length, xss: window.__xss,
        panelOculto: document.getElementById('panel-importar-rubrica').classList.contains('hidden') };
    });
    const r0 = imp.rub[0] || {};
    ok(imp.rub.length === 3 && JSON.stringify(imp.rub.map(i => i.peso)) === '[30,50.5,19.5]', 'Importar CSV: 3 ítems con sus pesos (decimales con coma y punto)', JSON.stringify(imp.rub.map(i => i.peso)));
    ok(JSON.stringify(r0.criteriosOficialesIds) === '["cA"]' && r0.pesosCriterios?.cA === 30, 'Importar CSV: criterio sin vincular y reparto reescalado (20 -> 30)', JSON.stringify(r0));
    ok(JSON.stringify(imp.rub[1].criteriosOficialesIds) === '["cB"]' && !imp.rub[1].pesosCriterios, 'Importar CSV: código sin distinguir mayúsculas y sin reparto = a partes iguales');
    ok(r0.niveles?.[0]?.desc === 'Mal;\nmuy mal' && r0.niveles?.[2]?.desc === '<img src=x onerror="window.__xss=1">', 'Importar CSV: comillas, ; y saltos de línea dentro de una celda', JSON.stringify(r0.niveles));
    ok(imp.imgs === 0 && imp.xss === 0, 'Importar: el HTML de un descriptor se muestra como texto, no se ejecuta');
    ok(imp.panelOculto, 'Importar: el panel se cierra tras cargar');
    const guardada = await pagina.evaluate(async () => { await guardarRubricaActividad(); return appState.actividades[0].rubrica.map(i => i.peso); });
    ok(JSON.stringify(guardada) === '[30,50.5,19.5]', 'Importar: la rúbrica importada se guarda con las validaciones de pesos', JSON.stringify(guardada));

    // CSV guardado por Excel en español: separador «;» o «,» y codificación ANSI (Windows-1252)
    await pagina.evaluate(() => { abrirEditorRubrica('IMP'); abrirPanelImportarRubrica(); });
    const ansi = Buffer.from('Ítem,Peso,Criterios,Nivel 1 · puntos,Nivel 1 · descriptor,Nivel 2 · puntos,Nivel 2 · descriptor\r\nComprensión,,OLD.1,0,No,1,Sí\r\n', 'latin1');
    p = await subir('excel.csv', ansi);
    const ansiRes = await pagina.evaluate(() => estadoImportRubrica.analisis.items[0]);
    ok(!p.bloqueado && ansiRes?.nombre === 'Comprensión' && /OLD\.1 está inactivo/.test(p.texto) && /Sin pesos/.test(p.texto), 'Importar CSV ANSI con comas: acentos bien, criterio inactivo avisado, sin pesos = a partes iguales', p.texto.slice(0, 300));

    // Errores que bloquean
    const csvMalo = 'Ítem;Peso;Criterios;Nivel 1 · puntos;Nivel 1 · descriptor;Nivel 2 · puntos;Nivel 2 · descriptor\n' +
      'A;60;DIG.4.1.1 (50), DIG.4.2.1 (5);0;x;cinco;y\nB;;DIG.4.1.1;3;x;3;y\nC;40;DIG.4.1.1 (40), DIG.4.2.1;0;x;1;y\n';
    p = await subir('malo.csv', Buffer.from(csvMalo, 'utf8'));
    ok(p.bloqueado && /Faltan pesos en: fila 3/.test(p.texto) && /«cinco» no es un número/.test(p.texto) && /el reparto suma 55 y el ítem pesa 60/.test(p.texto)
      && /todos los niveles valen 3/.test(p.texto) && /reparto de todos los criterios o de ninguno/.test(p.texto), 'Importar: errores por fila bloquean la carga', p.texto.slice(0, 600));
    p = await subir('roto.xlsx', Buffer.from('PK\x03\x04xxxx', 'latin1'));
    ok(p.bloqueado && /No se pudo leer el archivo de Excel/.test(p.texto), 'Importar: un .xlsx dañado da un error claro', p.texto);
    // Excel real: pesos con formato de porcentaje (30 % se guarda como 0,3), números y textos
    const xlsx = await pagina.evaluate(() => {
      const ws = XLSX.utils.aoa_to_sheet([['Ítem', 'Peso (%)', 'Criterios', 'Nivel 1 · puntos', 'Nivel 1 · descriptor', 'Nivel 2 · puntos', 'Nivel 2 · descriptor'],
        ['Uno', 0.3, 'DIG.4.1.1 (20), DIG.4.2.1 (10)', 0, '=SUMA(1)', 7.5, 'Bien'], ['Dos', 0.7, 'DIG.4.2.1', 0, 'Mal', 7.5, 'Bien']]);
      ws.B2.z = '0%'; ws.B3.z = '0%';
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Rúbrica');
      return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
    });
    p = await subir('rubrica.xlsx', Buffer.from(xlsx, 'base64'));
    const xr = await pagina.evaluate(() => estadoImportRubrica.analisis.items.map(i => ({ n: i.nombre, w: i.peso, c: i.criterios.map(c => c.criterioId + ':' + c.reparto), d: i.niveles.map(n => n.puntos + '|' + n.desc) })));
    ok(!p.bloqueado && JSON.stringify(xr) === JSON.stringify([{ n: 'Uno', w: 30, c: ['cA:20', 'cB:10'], d: ['0|=SUMA(1)', '7.5|Bien'] }, { n: 'Dos', w: 70, c: ['cB:null'], d: ['0|Mal', '7.5|Bien'] }]),
      'Importar Excel (.xlsx): pesos en %, reparto, decimales y textos que parecen fórmulas', p.texto.slice(0, 200) + ' ' + JSON.stringify(xr));
    // Plantilla y exportación en Excel: se descargan y se pueden volver a importar
    const bajar = async (accion) => {
      const [d] = await Promise.all([pagina.waitForEvent('download', { timeout: 10000 }), pagina.evaluate(accion)]);
      return { nombre: d.suggestedFilename(), buffer: fs.readFileSync(await d.path()) };
    };
    const pl = await bajar(() => descargarPlantillaRubrica('xlsx'));
    const hojas = await pagina.evaluate(b => XLSX.read(b, { type: 'base64' }).SheetNames, pl.buffer.toString('base64'));
    p = await subir(pl.nombre, pl.buffer);
    ok(/\.xlsx$/.test(pl.nombre) && JSON.stringify(hojas) === '["Rúbrica","Instrucciones","Criterios"]' && !p.bloqueado, 'Plantilla Excel: hojas Rúbrica, Instrucciones y Criterios, y se importa sin errores', JSON.stringify(hojas) + ' ' + p.texto.slice(0, 200));
    await pagina.evaluate(() => cargarImportacionRubricaEnEditor());
    const antes = await pagina.evaluate(() => JSON.stringify(tempRubricaEditorState.map(({ id, ...x }) => x)));
    const ex = await bajar(() => exportarRubricaFormatoImportacion('xlsx'));
    await pagina.evaluate(() => abrirPanelImportarRubrica());
    p = await subir(ex.nombre, ex.buffer);
    await pagina.evaluate(() => cargarImportacionRubricaEnEditor());
    const despues = await pagina.evaluate(() => JSON.stringify(tempRubricaEditorState.map(({ id, ...x }) => x)));
    ok(!p.bloqueado && antes === despues, 'Exportar en Excel y volver a importar da la misma rúbrica', antes + ' / ' + despues);
    await pagina.evaluate(() => abrirPanelImportarRubrica());
    p = await subir('cambiado.csv', Buffer.from('PK\x03\x04xxxx', 'latin1'));
    ok(p.bloqueado && /Excel con la extensión cambiada/.test(p.texto), 'Importar: detecta un Excel renombrado a .csv', p.texto);
    p = await subir('hostil.json', Buffer.from('{"items":[{"nombre":"x","__proto__":{"admin":true},"niveles":[{"puntos":0},{"puntos":1}]}]}', 'utf8'));
    ok(p.bloqueado && /claves no permitidas/.test(p.texto), 'Importar JSON: rechaza __proto__', p.texto);

    // JSON válido, exportación de ida y vuelta, y conservación de ids al reemplazar
    const j = await pagina.evaluate(() => {
      const o = {};
      const crit = appState.criterios;
      const json = JSON.stringify({ formato: 'edueval-rubrica', version: 1, items: [
        { nombre: 'Uno', peso: 70, criterios: [{ codigo: 'DIG.4.1.1', reparto: 40 }, { codigo: 'cB', reparto: 30 }], niveles: [{ puntos: 0, descriptor: 'a' }, { puntos: 2, descriptor: 'b' }] },
        { nombre: 'Dos', peso: 30, criterios: ['DIG.4.2.1'], niveles: [{ puntos: 0, descriptor: 'a' }, { puntos: 1, descriptor: 'b' }] }] });
      const errs = [];
      const an = analizarRubricaImportada(itemsCrudosDesdeJsonRubrica(json, errs), crit);
      o.jsonErrores = errs.concat(an.errores);
      const rub = construirRubricaImportada(an, {});
      o.jsonReparto = rub[0].pesosCriterios;
      const csv = csvDesdeFormatoIntercambio(rubricaEnFormatoIntercambio(rub));
      const errs2 = [];
      const an2 = analizarRubricaImportada(itemsCrudosDesdeCsvRubrica(parsearCsvRubrica(decodificarTextoImportado(new TextEncoder().encode(csv).buffer)), errs2), crit);
      const rub2 = construirRubricaImportada(an2, {});
      const limpio = r => r.map(({ id, ...x }) => x);
      o.idaVuelta = errs2.length === 0 && an2.errores.length === 0 && JSON.stringify(limpio(rub2)) === JSON.stringify(limpio(rub));
      o.formula = csvDesdeFormatoIntercambio([{ nombre: '=HYPERLINK("x")', peso: 100, criterios: [], niveles: [{ puntos: 0, descriptor: '+1' }, { puntos: 1, descriptor: 'ok' }] }]);
      const actuales = [{ id: 'viejo-1', nombre: 'Uno ' }, { id: 'viejo-2', nombre: 'Otro' }];
      o.conservados = conservarIdsPorNombreRubrica(rub2, actuales);
      o.ids = rub2.map(i => i.id.startsWith('viejo') ? i.id : 'nuevo');
      return o;
    });
    ok(j.jsonErrores.length === 0 && j.jsonReparto?.cA === 40 && j.jsonReparto?.cB === 30, 'Importar JSON: pesos y reparto (por código o id interno)', JSON.stringify(j));
    ok(j.idaVuelta, 'Exportar en formato de importación y volver a importar da la misma rúbrica');
    ok(/^﻿?Ítem/.test(j.formula) && /'=HYPERLINK/.test(j.formula) && /;'\+1;/.test(j.formula), 'Exportar: los textos que empiezan por = o + no se convierten en fórmulas en Excel', j.formula.slice(0, 200));
    ok(j.conservados === 1 && JSON.stringify(j.ids) === '["viejo-1","nuevo"]', 'Reemplazar: conserva el id de los ítems que se llaman igual', JSON.stringify(j));
  } finally { await navegador.close(); servidor.close(); }
}

(async () => {
  comprobacionesEstaticas();
  await comprobacionesNavegador();
  console.log(fallos ? `\n${fallos} comprobación(es) fallida(s).` : '\nTodas las comprobaciones han pasado.');
  process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
