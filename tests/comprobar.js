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
    // v2.59: «Exportar rúbrica» abre un panel con Excel, CSV, JSON y Classroom (el de importar ya no lleva estas opciones)
    await pagina.click('#btn-exportar-rubrica');
    const pe = await pagina.evaluate(() => ({ visible: !document.getElementById('panel-exportar-rubrica').classList.contains('hidden'), importar: document.getElementById('panel-importar-rubrica').classList.contains('hidden'),
      opciones: [...document.querySelectorAll('#panel-exportar-rubrica [data-exportar-rubrica]')].map(b => b.dataset.exportarRubrica + (b.disabled ? ':off' : '')),
      aviso: !document.getElementById('exportar-rubrica-aviso').classList.contains('hidden'), enImportar: document.querySelectorAll('#panel-importar-rubrica [data-onclick*="exportarRubrica"]').length }));
    const [descarga] = await Promise.all([pagina.waitForEvent('download', { timeout: 10000 }), pagina.click('#panel-exportar-rubrica [data-exportar-rubrica="xlsx"]')]);
    const ex = { nombre: descarga.suggestedFilename(), buffer: fs.readFileSync(await descarga.path()) };
    const peVacia = await pagina.evaluate(() => {
      const guardada = tempRubricaEditorState; cerrarPanelExportarRubrica(); tempRubricaEditorState = []; abrirPanelExportarRubrica();
      const o = { aviso: !document.getElementById('exportar-rubrica-aviso').classList.contains('hidden'), todasOff: [...document.querySelectorAll('#panel-exportar-rubrica [data-exportar-rubrica]')].every(b => b.disabled) };
      tempRubricaEditorState = guardada; abrirPanelImportarRubrica(); o.cierraAlImportar = document.getElementById('panel-exportar-rubrica').classList.contains('hidden'); cancelarImportarRubrica();
      return o;
    });
    ok(pe.visible && pe.importar && JSON.stringify(pe.opciones) === '["xlsx","csv","json","classroom"]' && !pe.aviso && pe.enImportar === 0 && /\.xlsx$/.test(ex.nombre) && peVacia.aviso && peVacia.todasOff && peVacia.cierraAlImportar,
      'Exportar rúbrica: un botón abre las opciones (Excel, CSV, JSON y Classroom); sin ítems avisa y no deja exportar', JSON.stringify({ pe, peVacia, nombre: ex.nombre }));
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

    // ===== Ajuste «Usar Séneca» (v2.36): sin datos vinculados empieza desactivado. Nombres e identificadores inventados. =====
    const ajS = await pagina.evaluate(async () => {
      const o = {};
      const oculto = sel => { const e = document.querySelector(sel); return !!e && getComputedStyle(e).display === 'none'; };
      const elementos = ['[data-onclick="openModalImportarSeneca()"]', '[data-onclick="openModalCriteriosSeneca()"]', '[data-onclick="openModalNotasSeneca()"]', '#alum-seneca-info', '#ay-q-3-5', '#ay-q-3-6', '#ay-q-3-7'];
      const respuestas = [];
      const oir = ev => { if (ev.data && /^edueval-seneca\/(recibido|notas)$/.test(ev.data.tipo)) respuestas.push(ev.data); };
      window.addEventListener('message', oir);
      const pedir = async (tipo, id) => { window.postMessage({ tipo, id, datos: {} }, location.origin); await new Promise(r => setTimeout(r, 300)); return respuestas.find(x => x.id === id) || null; };
      o.inicial = localStorage.getItem('edueval_usar_seneca');
      o.claseBody = document.body.classList.contains('sin-seneca');
      o.ocultos = elementos.map(oculto);
      o.ayudaAjusteVisible = !oculto('#ay-q-3-8');
      o.casilla = document.getElementById('cfg-usar-seneca').checked;
      const enlace = document.getElementById('cfg-descargar-extension');
      o.enlace = enlace && { href: enlace.getAttribute('href'), target: enlace.target, rel: enlace.rel, oculto: getComputedStyle(enlace).display === 'none' || !!enlace.closest('.solo-seneca') };
      o.rechazoAlumnado = await pedir('edueval-seneca/alumnado', 'aj-1');
      o.rechazoNotas = await pedir('edueval-seneca/pedir-notas', 'aj-2');
      o.pendiente = _senecaPendiente;
      // Valor inicial: activado solo si ya hay datos vinculados con Séneca
      localStorage.removeItem('edueval_usar_seneca');
      appState.criterios.push({ id: 'aj-crit', codigo: 'AJ.1', materiaId: 'aj-m', enunciado: 'Inventado', estado: 'activo', seneca: { criterioId: '1', codigo: 'AJ.1', entorno: 'formacion' } });
      iniciarAjusteSeneca();
      o.conDatos = localStorage.getItem('edueval_usar_seneca');
      appState.criterios = appState.criterios.filter(c => c.id !== 'aj-crit');
      localStorage.removeItem('edueval_usar_seneca');
      iniciarAjusteSeneca();
      o.sinDatos = localStorage.getItem('edueval_usar_seneca');
      // Activar desde Configuración: todo vuelve a verse
      const casilla = document.getElementById('cfg-usar-seneca');
      casilla.checked = true;
      cambiarUsarSeneca();
      o.activado = { guardado: localStorage.getItem('edueval_usar_seneca'), clase: document.body.classList.contains('sin-seneca'), ocultos: elementos.filter(s => s !== '#alum-seneca-info').map(oculto) };
      // Desactivar no borra vínculos
      const al = { id: 'aj-al', pseudonimo: 'ALU-9901', apellidos: 'Inventado', nombre: 'Uno', materiaId: 'aj-m', grupo: 'X', seneca: { alumnoId: '1000077', entorno: 'formacion' } };
      appState.alumnos.push(al);
      cambiarUsarSeneca(false);
      o.desactivado = { guardado: localStorage.getItem('edueval_usar_seneca'), casilla: casilla.checked, vinculo: (appState.alumnos.find(a => a.id === 'aj-al') || {}).seneca };
      appState.alumnos = appState.alumnos.filter(a => a.id !== 'aj-al');
      cambiarUsarSeneca(true);   // las comprobaciones de Séneca que siguen lo necesitan activado
      o.final = localStorage.getItem('edueval_usar_seneca');
      window.removeEventListener('message', oir);
      return o;
    });
    ok(ajS.inicial === '0' && ajS.claseBody && ajS.ocultos.every(Boolean) && ajS.ayudaAjusteVisible && !ajS.casilla,
      'Ajuste Séneca: sin datos vinculados empieza desactivado y oculta botones, ficha y ayuda de Séneca', JSON.stringify(ajS));
    ok(ajS.rechazoAlumnado && ajS.rechazoAlumnado.ok === false && /desactivado/.test(ajS.rechazoAlumnado.error) && ajS.rechazoNotas && ajS.rechazoNotas.tipo === 'edueval-seneca/notas' && ajS.rechazoNotas.ok === false && ajS.pendiente === null,
      'Ajuste Séneca: desactivado, rechaza lo que envía o pide la extensión y no guarda nada', JSON.stringify([ajS.rechazoAlumnado, ajS.rechazoNotas, ajS.pendiente]));
    ok(ajS.enlace && ajS.enlace.href === 'https://github.com/ralmcan619/edueval/releases/tag/extension_chrome' && ajS.enlace.target === '_blank' && /noopener/.test(ajS.enlace.rel) && !ajS.enlace.oculto,
      'Ajuste Séneca: el enlace para descargar la extensión se ve aunque Séneca esté desactivado y abre otra pestaña segura', JSON.stringify(ajS.enlace));
    ok(ajS.conDatos === '1' && ajS.sinDatos === '0', 'Ajuste Séneca: empieza activado solo si ya hay datos vinculados', JSON.stringify([ajS.conDatos, ajS.sinDatos]));
    ok(ajS.activado.guardado === '1' && !ajS.activado.clase && ajS.activado.ocultos.every(x => !x), 'Ajuste Séneca: al activarlo en Configuración vuelve a verse todo', JSON.stringify(ajS.activado));
    ok(ajS.desactivado.guardado === '0' && !ajS.desactivado.casilla && ajS.desactivado.vinculo && ajS.desactivado.vinculo.alumnoId === '1000077' && ajS.final === '1',
      'Ajuste Séneca: desactivarlo no borra los vínculos', JSON.stringify(ajS.desactivado));

    // ===== Importar alumnado de Séneca (v2.31). Nombres e identificadores inventados. =====
    const senFilas = [
      { alumnoId: '1000001', matricula: '2000001', apellidos: 'PEREZ GOMEZ', nombre: 'ana', unidad: '4º ESO A' },          // exacto (tildes y mayúsculas)
      { alumnoId: '1000002', matricula: '2000002', apellidos: 'Ruiz Soto', nombre: 'José', unidad: '4º ESO A' },           // probable: nombre compuesto incompleto
      { alumnoId: '1000003', matricula: '2000003', apellidos: 'López Díaz', nombre: 'Luis', unidad: '4º ESO A' },          // ambiguo: dos homónimos en EduEval
      { alumnoId: '1000005', matricula: '2000005', apellidos: 'Martín-Gil', nombre: 'Eva María', unidad: '4º ESO B' },     // ya vinculado; el nombre difiere
      { alumnoId: '1000008', matricula: '2000008', apellidos: 'Vega Ríos', nombre: 'Carmen', unidad: '4º ESO A' },         // homónima de alguien vinculado a otro id: nueva
      { alumnoId: '1000009', matricula: '2000009', apellidos: 'Gil Gil', nombre: 'Noa <img src=x onerror="window.__xss=2">', unidad: '4º ESO A' } // nueva; HTML como texto
    ];
    const senEdu = mat => {
      const al = (id, apellidos, nombre, seneca) => ({ id, pseudonimo: 'ALU-90' + id.slice(1), apellidos, nombre, materiaId: mat, grupo: '4º ESO A', email: '', portfolioUrl: '', ...(seneca ? { seneca } : {}) });
      return [al('a1', 'Pérez Gómez', 'Ana'), al('a2', 'Ruiz Soto', 'José María'), al('a3', 'López Díaz', 'Luis'), al('a4', 'López Díaz', 'Luis'),
        al('a5', 'Martín Gil', 'Eva', { alumnoId: '1000005', matricula: '1999995', grupoId: '', unidad: '4º ESO A', curso: '2025-2026', entorno: 'formacion', vinculado: '2026-01-10' }),
        al('a6', 'Sanz Mora', 'Pablo'), al('a7', 'Vega Ríos', 'Carmen', { alumnoId: '9999999', entorno: 'formacion' })];
    };
    const s1 = await pagina.evaluate(({ senFilas, edu }) => {
      const o = {};
      const r = emparejarAlumnadoSeneca(senFilas, edu, 'formacion').filas;
      o.tipos = r.map(f => f.tipo + ':' + (f.destino || '-'));
      o.avisoNombre = r[3].aviso;
      o.ambiguoCand = r[2].candidatos;
      o.orden = nombresParecidosSeneca({ apellidos: 'Gómez Pérez', nombre: 'Ana' }, { apellidos: 'Pérez Gómez', nombre: 'Ana' });
      o.letra = nombresParecidosSeneca({ apellidos: 'Fernandez Ortega', nombre: 'Lucia' }, { apellidos: 'Fernández Ortego', nombre: 'Lucía' });
      o.apellido = nombresParecidosSeneca({ apellidos: 'Ortega Ruiz', nombre: 'Lucía' }, { apellidos: 'Ortega', nombre: 'Lucía' });
      o.distintos = nombresParecidosSeneca({ apellidos: 'Ruiz', nombre: 'Ana' }, { apellidos: 'Ruiz', nombre: 'Eva' });
      // Dos personas en Séneca con el mismo nombre y una sola en EduEval: nadie se empareja solo
      const dos = emparejarAlumnadoSeneca([{ alumnoId: '1', apellidos: 'Sanz Mora', nombre: 'Pablo' }, { alumnoId: '2', apellidos: 'Sanz Mora', nombre: 'Pablo' }], edu, 'formacion').filas;
      o.homonimosSeneca = dos.map(f => f.tipo + ':' + (f.destino || '-'));
      // Archivo del Séneca real: los vínculos de pruebas no cuentan y la persona vuelve a proponerse por nombre
      o.real = emparejarAlumnadoSeneca([senFilas[4]], edu, 'produccion').filas.map(f => f.tipo + ':' + f.destino);
      // Validación del archivo
      o.otroFormato = validarArchivoSeneca({ formato: 'otro', version: 1, alumnado: [] }).errores;
      o.repetido = validarArchivoSeneca({ formato: 'edueval-seneca-alumnado', version: 1, alumnado: [senFilas[0], senFilas[0]] }).errores;
      o.sinId = validarArchivoSeneca({ formato: 'edueval-seneca-alumnado', version: 1, alumnado: [{ alumnoId: 'abc', nombre: 'X' }] }).errores;
      o.entornoRaro = validarArchivoSeneca({ formato: 'edueval-seneca-alumnado', version: 1, entorno: 'loquesea', alumnado: [senFilas[0]] }).datos.entorno;
      o.entornoReal = validarArchivoSeneca({ formato: 'edueval-seneca-alumnado', version: 1, entorno: 'produccion', alumnado: [senFilas[0]] }).datos.entorno;
      // Salvaguardas al guardar
      const f = (alumnoId, destino) => ({ s: { alumnoId, apellidos: 'X', nombre: 'Y' }, tipo: 'exacto', destino, ok: true });
      o.dosFilas = comprobarFilasSeneca([f('1000001', 'a6'), f('1000002', 'a6')], edu, 'formacion');
      o.yaVinculado = comprobarFilasSeneca([f('1000001', 'a7')], edu, 'formacion');
      o.idDeOtro = comprobarFilasSeneca([f('1000005', 'a6')], edu, 'formacion');
      o.correcto = comprobarFilasSeneca([f('1000001', 'a1'), f('1000009', '__nuevo')], edu, 'formacion');
      return o;
    }, { senFilas, edu: senEdu('M1') });
    ok(JSON.stringify(s1.tipos) === JSON.stringify(['exacto:a1', 'probable:a2', 'ambiguo:-', 'vinculado:a5', 'nuevo:__nuevo', 'nuevo:__nuevo']),
      'Séneca: exacto, probable, ambiguo, ya vinculado y nuevos (el vinculado a otro id no se ofrece)', JSON.stringify(s1.tipos));
    ok(/Martín Gil, Eva/.test(s1.avisoNombre) && JSON.stringify(s1.ambiguoCand) === '["a3","a4"]', 'Séneca: avisa si el nombre cambió y ofrece los dos homónimos', JSON.stringify(s1));
    ok(!!s1.orden && !!s1.letra && !!s1.apellido && s1.distintos === '', 'Séneca: parecidos por orden, una letra y apellido que falta; nombres distintos no', JSON.stringify([s1.orden, s1.letra, s1.apellido, s1.distintos]));
    ok(JSON.stringify(s1.homonimosSeneca) === '["ambiguo:-","ambiguo:-"]', 'Séneca: dos homónimos en Séneca y uno en EduEval se eligen a mano', JSON.stringify(s1.homonimosSeneca));
    ok(JSON.stringify(s1.real) === '["exacto:a7"]', 'Séneca: un archivo del Séneca real sustituye los vínculos de pruebas', JSON.stringify(s1.real));
    ok(s1.otroFormato.length === 1 && /repetido/.test(s1.repetido.join()) && /identificador/.test(s1.sinId.join()) && s1.entornoRaro === 'formacion' && s1.entornoReal === 'produccion',
      'Séneca: valida el formato, los identificadores repetidos o no numéricos y el entorno', JSON.stringify(s1));
    ok(/dos filas/.test(s1.dosFilas) && /otra persona de Séneca/.test(s1.yaVinculado) && /ya pertenece/.test(s1.idDeOtro) && s1.correcto === '',
      'Séneca: bloquea una persona en dos filas, un vínculo ya ocupado y un identificador ajeno', JSON.stringify([s1.dosFilas, s1.yaVinculado, s1.idDeOtro, s1.correcto]));

    // Asistente completo: archivo de pruebas, confirmar, guardar, conservar al editar y quitar vínculo
    await pagina.evaluate(({ edu }) => { const m = appState.materias[0].id; appState.alumnos = edu.map(a => ({ ...a, materiaId: m })); appState.evaluaciones = []; window.__xss = 0; openModalImportarSeneca(); }, { edu: senEdu('M1') });
    const archivoSeneca = { formato: 'edueval-seneca-alumnado', version: 1, entorno: 'formacion', cursoAcademico: '2026-2027', grupo: { id: '30000001', texto: '4º de E.S.O. / DIG' }, alumnado: senFilas };
    await pagina.setInputFiles('#file-importar-seneca', { name: 'alumnado.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(archivoSeneca), 'utf8') });
    await pagina.waitForSelector('#seneca-tabla table', { timeout: 5000 });
    const ui = await pagina.evaluate(() => ({ filas: document.querySelectorAll('#seneca-tabla tbody tr').length, aviso: document.getElementById('seneca-resumen').textContent,
      imgs: document.querySelectorAll('#seneca-tabla img').length, xss: window.__xss, guardarBloqueado: document.getElementById('btn-guardar-seneca').disabled,
      ausentes: document.getElementById('seneca-ausentes').textContent }));
    ok(ui.filas === 6 && /entorno de pruebas/.test(ui.aviso) && ui.imgs === 0 && ui.xss === 0, 'Séneca: el asistente muestra 6 filas, avisa del entorno de pruebas y no ejecuta HTML', JSON.stringify(ui));
    ok(/Sanz Mora, Pablo/.test(ui.ausentes) && /López Díaz, Luis/.test(ui.ausentes), 'Séneca: lista quién de EduEval no está en el archivo (sin borrarlo)', ui.ausentes);
    await pagina.evaluate(() => confirmarFilasSeneca('exacto'));
    await pagina.selectOption('#seneca-tabla select[data-fila="2"]', 'a3');
    await pagina.evaluate(() => confirmarFilasSeneca('nuevo'));
    const contador = await pagina.textContent('#seneca-contador');
    ok(/Se vincularán: 2/.test(contador) && /Se crearán: 2/.test(contador) && /Sin confirmar \(no se guardan\): 1/.test(contador), 'Séneca: el contador refleja lo confirmado', contador);
    await pagina.evaluate(() => { window.__guardado = guardarImportacionSeneca(); });
    await pagina.waitForSelector('#modal-confirmacion-app:not(.hidden)', { timeout: 5000 });
    await pagina.click('#btn-confirm-app-aceptar');
    const g1 = await pagina.evaluate(async () => {
      await window.__guardado;
      const por = id => appState.alumnos.find(a => a.id === id) || {};
      const nuevos = appState.alumnos.filter(a => a.seneca && ['1000008', '1000009'].includes(a.seneca.alumnoId));
      return { a1: por('a1').seneca, a2: por('a2').seneca, a3: por('a3').seneca, a4: por('a4').seneca, a5: por('a5'), total: appState.alumnos.length,
        nuevos: nuevos.map(a => [a.apellidos, a.grupo, a.materiaId === appState.materias[0].id, !!a.pseudonimo]),
        insignias: document.querySelectorAll('#tabla-alumnos-body .fa-link').length, cerrado: document.getElementById('modal-importar-seneca').classList.contains('hidden'),
        punto: obtenerPuntosRestauracion()[0]?.motivo };
    });
    ok(g1.a1?.alumnoId === '1000001' && g1.a1?.matricula === '2000001' && g1.a1?.grupoId === '30000001' && g1.a1?.curso === '2026-2027' && g1.a1?.entorno === 'formacion' && /^\d{4}-\d{2}-\d{2}$/.test(g1.a1?.vinculado || ''),
      'Séneca: el exacto confirmado guarda identificador, matrícula, grupo, curso, entorno y fecha', JSON.stringify(g1.a1));
    ok(!g1.a2 && g1.a3?.alumnoId === '1000003' && !g1.a4, 'Séneca: el probable sin confirmar no se guarda; el ambiguo elegido sí', JSON.stringify([g1.a2, g1.a3, g1.a4]));
    ok(g1.a5.apellidos === 'Martín Gil' && g1.a5.nombre === 'Eva' && g1.a5.seneca.matricula === '2000005' && g1.a5.seneca.unidad === '4º ESO B' && g1.a5.seneca.vinculado === '2026-01-10',
      'Séneca: el ya vinculado actualiza matrícula y unidad, conserva su nombre y la fecha del vínculo', JSON.stringify(g1.a5));
    ok(g1.total === 9 && JSON.stringify(g1.nuevos.map(n => n[1])) === '["4º ESO A","4º ESO A"]' && g1.nuevos.every(n => n[2] && n[3]), 'Séneca: crea los nuevos con su unidad como grupo, en la materia y con pseudónimo', JSON.stringify(g1));
    ok(g1.cerrado && g1.insignias >= 5 && g1.punto === 'Antes de importar alumnado de Séneca', 'Séneca: cierra el asistente, marca a los vinculados y deja un punto de restauración', JSON.stringify(g1));

    const g2 = await pagina.evaluate(async () => {
      const o = {};
      editarAlumno('a1');
      o.ficha = document.getElementById('alum-seneca-texto').textContent;
      o.fichaVisible = !document.getElementById('alum-seneca-info').classList.contains('hidden');
      document.getElementById('alum-grupo').value = '4º ESO C';
      await guardarAlumno();
      o.trasEditar = appState.alumnos.find(a => a.id === 'a1').seneca?.alumnoId;
      openModalAlumno();
      o.fichaNueva = document.getElementById('alum-seneca-info').classList.contains('hidden');
      // Copias de seguridad: el campo nuevo se valida, se conserva y las copias antiguas siguen valiendo
      const copia = JSON.parse(JSON.stringify({ materias: appState.materias, criterios: [], alumnos: appState.alumnos, actividades: [], evaluaciones: [] }));
      o.copiaValida = validarDatosBackup(copia).valido;
      o.copiaConserva = normalizarEstado(copia).alumnos.find(a => a.id === 'a1').seneca?.alumnoId;
      o.antiguaValida = validarDatosBackup({ materias: appState.materias, alumnos: [{ id: 'v1', nombre: 'A', apellidos: 'B', materiaId: appState.materias[0].id }] }).valido;
      return o;
    });
    ok(/Vinculado con Séneca \(entorno de pruebas\)/.test(g2.ficha) && g2.fichaVisible && g2.fichaNueva, 'Séneca: la ficha muestra el vínculo (y no aparece al añadir un alumno)', JSON.stringify(g2));
    ok(g2.trasEditar === '1000001', 'Séneca: editar al alumno conserva su vínculo', String(g2.trasEditar));
    ok(g2.copiaValida && g2.copiaConserva === '1000001' && g2.antiguaValida, 'Séneca: las copias con el campo nuevo y las antiguas sin él son válidas', JSON.stringify(g2));

    // Segunda importación del mismo archivo: lo vinculado se reconoce por el identificador
    const segunda = await pagina.evaluate(edu => emparejarAlumnadoSeneca(edu, appState.alumnos.filter(a => a.materiaId === appState.materias[0].id), 'formacion').filas.map(f => f.tipo), senFilas);
    ok(JSON.stringify(segunda) === JSON.stringify(['vinculado', 'probable', 'vinculado', 'vinculado', 'vinculado', 'vinculado']), 'Séneca: una segunda importación reconoce a todos los ya vinculados', JSON.stringify(segunda));

    await pagina.evaluate(() => { closeModals(); editarAlumno('a3'); window.__quitar = quitarVinculoSenecaAlumno(); });
    await pagina.waitForSelector('#modal-confirmacion-app:not(.hidden)', { timeout: 5000 });
    await pagina.click('#btn-confirm-app-aceptar');
    const quitado = await pagina.evaluate(async () => { await window.__quitar; const a = appState.alumnos.find(x => x.id === 'a3'); return { seneca: a.seneca, nombre: a.nombre, oculto: document.getElementById('alum-seneca-info').classList.contains('hidden') }; });
    ok(quitado.seneca === undefined && quitado.nombre === 'Luis' && quitado.oculto, 'Séneca: «Quitar vínculo» borra solo el vínculo', JSON.stringify(quitado));

    // ===== Envío directo desde la extensión (v2.32): mensaje en la ventana, sin archivo =====
    const enviar = (mensaje) => pagina.evaluate(m => new Promise(res => {
      const t = setTimeout(() => { window.removeEventListener('message', f); res(null); }, 1500);
      function f(ev) { if (ev.data && ev.data.tipo === 'edueval-seneca/recibido' && ev.data.id === m.id) { clearTimeout(t); window.removeEventListener('message', f); res(ev.data); } }
      window.addEventListener('message', f);
      window.postMessage(m, '*');
    }), mensaje);
    await pagina.evaluate(() => closeModals());
    let acuse = await enviar({ tipo: 'edueval-seneca/alumnado', id: 'envio-1', datos: archivoSeneca });
    let vista = await pagina.evaluate(() => ({ abierto: !document.getElementById('modal-importar-seneca').classList.contains('hidden'), resumen: document.getElementById('seneca-resumen').textContent,
      filas: document.querySelectorAll('#seneca-tabla tbody tr').length, seccion: !document.getElementById('sec-alumnado').classList.contains('hidden') }));
    ok(acuse?.ok === true && vista.abierto && vista.seccion && /Recibido de la extensión/.test(vista.resumen) && vista.filas === 6, 'Envío directo: acusa recibo y abre el asistente con el alumnado', JSON.stringify([acuse, vista]));
    await pagina.evaluate(() => closeModals());
    acuse = await enviar({ tipo: 'edueval-seneca/alumnado', id: 'envio-1', datos: archivoSeneca });
    vista = await pagina.evaluate(() => !document.getElementById('modal-importar-seneca').classList.contains('hidden'));
    ok(acuse?.ok === true && vista === false, 'Envío directo: un reintento del mismo envío no vuelve a abrir el asistente', JSON.stringify([acuse, vista]));
    acuse = await enviar({ tipo: 'edueval-seneca/alumnado', id: 'envio-2', datos: { formato: 'otro' } });
    ok(acuse?.ok === false && /no es un listado/.test(acuse.error), 'Envío directo: un contenido no válido se rechaza y se explica', JSON.stringify(acuse));
    acuse = await enviar({ tipo: 'otra-cosa', id: 'envio-3', datos: archivoSeneca });
    ok(acuse === null, 'Envío directo: los mensajes ajenos se ignoran');
    // Con EduEval bloqueada, espera al desbloqueo
    await pagina.evaluate(() => { closeModals(); bloquearPantalla(); });
    acuse = await enviar({ tipo: 'edueval-seneca/alumnado', id: 'envio-4', datos: archivoSeneca });
    const bloqueada = await pagina.evaluate(() => !document.getElementById('modal-importar-seneca').classList.contains('hidden'));
    await pagina.fill('#bloqueo-clave-input', 'prueba-123456');
    await pagina.evaluate(() => desbloquearPantalla());
    await pagina.waitForSelector('#modal-importar-seneca:not(.hidden)', { timeout: 10000 }).catch(() => {});
    const trasDesbloquear = await pagina.evaluate(() => !document.getElementById('modal-importar-seneca').classList.contains('hidden'));
    ok(acuse?.ok === true && !bloqueada && trasDesbloquear, 'Envío directo: con EduEval bloqueada espera y se abre al desbloquear', JSON.stringify([acuse, bloqueada, trasDesbloquear]));

    // ===== Criterios de Séneca (v2.33): emparejar criterios y guardar su identificador =====
    const critSen = [
      { id: '15562', codigo: 'DIG.4.1.1', texto: 'Conectar dispositivos.', competencia: 'DIG.4.1' },   // mismo código
      { id: '15563', codigo: 'DIG.4.1.2', texto: 'Instalar sistemas.', competencia: 'DIG.4.1' },       // mismo código (en EduEval en minúsculas y con espacio)
      { id: '15568', codigo: 'DIG.4.2.1', texto: 'Gestionar el aprendizaje.', competencia: 'DIG.4.2' }, // ambiguo: dos en EduEval
      { id: '15575', codigo: 'DIG.4.3.1', texto: 'Proteger datos.', competencia: 'DIG.4.3' },          // ya vinculado
      { id: '15581', codigo: 'DIG.4.4.1', texto: 'Uso ético <img src=x onerror="window.__xss=3">', competencia: 'DIG.4.4' } // no está en EduEval
    ];
    const archivoCrit = { formato: 'edueval-seneca-criterios', version: 1, entorno: 'formacion', cursoAcademico: '2026-2027', grupo: { id: '30000001', texto: '4º de E.S.O. / DIG / 4º ESO A' }, materia: 'DIG',
      configuracion: { sistemaCriterial: true, categorias: ['EDUEVAL'] }, competencias: [{ id: '8196', codigo: 'DIG.4.4', texto: 'Ciudadanía digital crítica.' }], criterios: critSen };
    const critEdu = mat => [
      { id: 'k1', codigo: 'DIG.4.1.1', materiaId: mat, competencia: 'CE1', enunciado: 'Uno', peso: null, estado: 'activo' },
      { id: 'k2', codigo: 'dig.4.1.2 ', materiaId: mat, competencia: 'CE1', enunciado: 'Dos', peso: null, estado: 'activo' },
      { id: 'k3', codigo: 'DIG.4.2.1', materiaId: mat, competencia: 'CE2', enunciado: 'Tres A', peso: null, estado: 'activo' },
      { id: 'k4', codigo: 'DIG.4.2.1', materiaId: mat, competencia: 'CE2', enunciado: 'Tres B', peso: null, estado: 'activo' },
      { id: 'k5', codigo: 'DIG.4.3.1', materiaId: mat, competencia: 'CE3', enunciado: 'Cuatro', peso: null, estado: 'activo', seneca: { criterioId: '15575', codigo: 'DIG.4.3.1', entorno: 'formacion', vinculado: '2026-01-10' } },
      { id: 'k6', codigo: 'DIG.9.9.9', materiaId: mat, competencia: 'CE9', enunciado: 'Propio', peso: null, estado: 'activo' }
    ];
    const c1 = await pagina.evaluate(({ critSen, edu, archivoCrit }) => {
      const o = {};
      o.tipos = emparejarCriteriosSeneca(critSen, edu, 'formacion').map(f => f.tipo + ':' + (f.destino || '-'));
      o.real = emparejarCriteriosSeneca([critSen[3]], edu, 'produccion').map(f => f.tipo + ':' + f.destino);
      // Con dos del mismo código, si solo uno está activo se elige ese
      o.inactivo = emparejarCriteriosSeneca([critSen[2]], edu.map(c => c.id === 'k4' ? { ...c, estado: 'inactivo' } : c), 'formacion').map(f => f.tipo + ':' + f.destino);
      o.otroFormato = validarCriteriosSeneca({ formato: 'edueval-seneca-alumnado', version: 1, criterios: [] }).errores;
      o.malCodigo = validarCriteriosSeneca({ ...archivoCrit, criterios: [{ id: '1', codigo: 'hola' }] }).errores;
      o.repetido = validarCriteriosSeneca({ ...archivoCrit, criterios: [critSen[0], { ...critSen[1], codigo: 'DIG.4.1.1' }] }).errores;
      o.valido = validarCriteriosSeneca(archivoCrit);
      const f = (id, destino) => ({ s: { id, codigo: 'X' }, tipo: 'codigo', destino, ok: true });
      o.dosVeces = comprobarCriteriosSeneca([f('15562', 'k6'), f('15563', 'k6')], edu, 'formacion');
      o.ocupado = comprobarCriteriosSeneca([f('15562', 'k5')], edu, 'formacion');
      o.idDeOtro = comprobarCriteriosSeneca([f('15575', 'k6')], edu, 'formacion');
      o.correcto = comprobarCriteriosSeneca([f('15562', 'k1'), f('15581', '__nuevo'), { ...f('15568', '__ninguno') }], edu, 'formacion');
      return o;
    }, { critSen, edu: critEdu('M1'), archivoCrit });
    ok(JSON.stringify(c1.tipos) === JSON.stringify(['codigo:k1', 'codigo:k2', 'ambiguo:-', 'vinculado:k5', 'nuevo:__nuevo']), 'Criterios Séneca: mismo código (aunque cambien mayúsculas o espacios), ambiguo, vinculado y nuevo', JSON.stringify(c1.tipos));
    ok(JSON.stringify(c1.real) === '["codigo:k5"]' && JSON.stringify(c1.inactivo) === '["codigo:k3"]', 'Criterios Séneca: el Séneca real ignora vínculos de pruebas y se prefiere el criterio activo', JSON.stringify([c1.real, c1.inactivo]));
    ok(c1.otroFormato.length === 1 && /código/.test(c1.malCodigo.join()) && /repetido/.test(c1.repetido.join()) && c1.valido.errores.length === 0 && c1.valido.datos.criterios.length === 5,
      'Criterios Séneca: valida formato, códigos y repetidos', JSON.stringify(c1));
    ok(/dos criterios de Séneca/.test(c1.dosVeces) && /ya está vinculado con otro/.test(c1.ocupado) && /ya está vinculado con/.test(c1.idDeOtro) && c1.correcto === '',
      'Criterios Séneca: bloquea un criterio en dos filas y vínculos ya ocupados', JSON.stringify([c1.dosVeces, c1.ocupado, c1.idDeOtro, c1.correcto]));

    // Envío directo de criterios: abre el asistente en Materias y Criterios con la materia que comparte códigos
    await pagina.evaluate(({ edu }) => {
      closeModals();
      appState.materias.push({ id: 'mat-vacia', nombre: 'Otra', curso: '1º' });
      const m = appState.materias[0].id;
      appState.criterios = edu.map(c => ({ ...c, materiaId: m }));
      window.__xss = 0;
    }, { edu: critEdu('M1') });
    acuse = await enviar({ tipo: 'edueval-seneca/criterios', id: 'crit-1', datos: archivoCrit });
    await pagina.waitForSelector('#modal-criterios-seneca:not(.hidden)', { timeout: 5000 }).catch(() => {});
    const vc = await pagina.evaluate(() => ({ abierto: !document.getElementById('modal-criterios-seneca').classList.contains('hidden'), seccion: !document.getElementById('sec-asignaturas').classList.contains('hidden'),
      materia: document.getElementById('critsen-materia').value === appState.materias[0].id, filas: document.querySelectorAll('#critsen-tabla tbody tr').length,
      resumen: document.getElementById('critsen-resumen').textContent, sinPareja: document.getElementById('critsen-sin-pareja').textContent, imgs: document.querySelectorAll('#critsen-tabla img').length, xss: window.__xss,
      contador: document.getElementById('critsen-contador').textContent }));
    ok(acuse?.ok === true && vc.abierto && vc.seccion && vc.materia && vc.filas === 5 && /Recibido de la extensión/.test(vc.resumen) && /entorno de pruebas/.test(vc.resumen) && vc.imgs === 0 && vc.xss === 0,
      'Criterios Séneca: el envío directo abre el asistente con la materia que comparte códigos y no ejecuta HTML', JSON.stringify([acuse, vc]));
    ok(/DIG\.9\.9\.9/.test(vc.sinPareja) && /DIG\.4\.2\.1/.test(vc.sinPareja) && !/DIG\.4\.1\.1/.test(vc.sinPareja) && /Se vincularán: 2/.test(vc.contador),
      'Criterios Séneca: lista los criterios sin pareja y confirma solos los de mismo código', JSON.stringify(vc));
    acuse = await enviar({ tipo: 'edueval-seneca/criterios', id: 'crit-2', datos: { ...archivoCrit, criterios: [{ id: 'x', codigo: 'DIG.4.1.1' }] } });
    ok(acuse?.ok === false && /identificador/.test(acuse.error), 'Criterios Séneca: un envío no válido se rechaza y se explica', JSON.stringify(acuse));
    await pagina.selectOption('#critsen-tabla select[data-fila="2"]', 'k3');
    await pagina.evaluate(() => confirmarCriteriosSeneca('nuevo'));
    await pagina.evaluate(() => { window.__guardadoCrit = guardarCriteriosSeneca(); });
    await pagina.waitForSelector('#modal-confirmacion-app:not(.hidden)', { timeout: 5000 });
    await pagina.click('#btn-confirm-app-aceptar');
    const gc = await pagina.evaluate(async () => {
      await window.__guardadoCrit;
      const por = id => appState.criterios.find(c => c.id === id) || {};
      const nuevo = appState.criterios.find(c => c.seneca && c.seneca.criterioId === '15581');
      document.getElementById('filtro-materia-criterios').value = appState.materias[0].id;
      renderCriterios();
      return { k1: por('k1').seneca, k2: por('k2'), k3: por('k3').seneca, k4: por('k4').seneca, k5: por('k5').seneca, k6: por('k6').seneca,
        nuevo: nuevo && { codigo: nuevo.codigo, competencia: nuevo.competencia, enunciado: nuevo.enunciado, materia: nuevo.materiaId === appState.materias[0].id, estado: nuevo.estado },
        total: appState.criterios.length, iconos: document.querySelectorAll('#tabla-criterios-body .fa-link').length,
        cerrado: document.getElementById('modal-criterios-seneca').classList.contains('hidden'), punto: obtenerPuntosRestauracion()[0]?.motivo };
    });
    ok(gc.k1?.criterioId === '15562' && gc.k1?.codigo === 'DIG.4.1.1' && gc.k1?.entorno === 'formacion' && gc.k1?.curso === '2026-2027' && /^\d{4}-\d{2}-\d{2}$/.test(gc.k1?.vinculado || '')
      && gc.k2.seneca?.criterioId === '15563' && gc.k2.codigo === 'dig.4.1.2 ' && gc.k3?.criterioId === '15568' && !gc.k4 && gc.k5?.vinculado === '2026-01-10' && !gc.k6,
      'Criterios Séneca: guarda identificador, código, entorno, curso y fecha sin cambiar el criterio de EduEval', JSON.stringify(gc));
    ok(gc.nuevo && gc.nuevo.codigo === 'DIG.4.4.1' && /^DIG\.4\.4 - Ciudadanía/.test(gc.nuevo.competencia) && /Uso ético/.test(gc.nuevo.enunciado) && gc.nuevo.materia && gc.nuevo.estado === 'activo' && gc.total === 7,
      'Criterios Séneca: crea el que falta con su competencia y el texto de Séneca', JSON.stringify(gc.nuevo));
    ok(gc.cerrado && gc.iconos === 5 && gc.punto === 'Antes de vincular criterios de Séneca', 'Criterios Séneca: cierra, marca los vinculados en la lista y deja un punto de restauración', JSON.stringify(gc));
    const gc2 = await pagina.evaluate(async archivoCrit => {
      const o = {};
      editarCriterio('k1');
      document.getElementById('crit-enunciado').value = 'Uno editado';
      await guardarCriterio();
      o.trasEditar = appState.criterios.find(c => c.id === 'k1').seneca?.criterioId;
      const copia = JSON.parse(JSON.stringify({ materias: appState.materias, criterios: appState.criterios, alumnos: [], actividades: [], evaluaciones: [] }));
      o.copiaValida = validarDatosBackup(copia).valido;
      o.copiaConserva = normalizarEstado(copia).criterios.find(c => c.id === 'k1').seneca?.criterioId;
      o.segunda = emparejarCriteriosSeneca(validarCriteriosSeneca(archivoCrit).datos.criterios, appState.criterios.filter(c => c.materiaId === appState.materias[0].id), 'formacion').map(f => f.tipo);
      return o;
    }, archivoCrit).catch(e => ({ error: String(e) }));
    ok(gc2.trasEditar === '15562' && gc2.copiaValida && gc2.copiaConserva === '15562', 'Criterios Séneca: editar el criterio y las copias de seguridad conservan el vínculo', JSON.stringify(gc2));
    ok(JSON.stringify(gc2.segunda) === JSON.stringify(['vinculado', 'vinculado', 'vinculado', 'vinculado', 'vinculado']), 'Criterios Séneca: una segunda lectura reconoce todos los vinculados', JSON.stringify(gc2.segunda));

    // ===== Enviar notas a Séneca (v2.35): nota de cada criterio en cada actividad, paquete sin nombres e informe =====
    const notas = await pagina.evaluate(() => {
      closeModals();
      const m = appState.materias[0].id;
      const sen = id => ({ alumnoId: id, matricula: '2' + id, grupoId: '30000001', unidad: '4º ESO A', curso: '2026-2027', entorno: 'formacion', vinculado: '2026-12-01' });
      appState.alumnos = appState.alumnos.filter(a => !String(a.id).startsWith('ns-'));
      appState.alumnos.push(
        { id: 'ns-a1', nombre: 'Ana', apellidos: 'Prueba Uno', grupo: '4A', materiaId: m, seneca: sen('1000001') },
        { id: 'ns-a2', nombre: 'Luis', apellidos: 'Prueba Dos', grupo: '4A', materiaId: m, seneca: sen('1000002') },
        { id: 'ns-a3', nombre: 'Eva', apellidos: 'Prueba Tres', grupo: '4A', materiaId: m, seneca: sen('1000003') },
        { id: 'ns-a4', nombre: 'Sin', apellidos: 'Vínculo', grupo: '4A', materiaId: m });
      const niv = [{ puntos: 0 }, { puntos: 10 }];
      appState.actividades.push(
        { id: 'ns-r1', titulo: 'Práctica redes', tipo: 'rubrica', materiaId: m, trimestre: '1', rubrica: [{ id: 'i1', nombre: 'Conexión', niveles: niv, criteriosOficialesIds: ['k1'] }, { id: 'i2', nombre: 'Uso', niveles: niv, criteriosOficialesIds: ['k3', 'k6'] }] },
        { id: 'ns-e1', titulo: 'Examen tema 1', tipo: 'examen', materiaId: m, trimestre: '1', ejercicios: [{ id: 'e1', enunciado: 'Uno', maxPuntos: 4, criteriosIds: ['k1'] }, { id: 'e2', enunciado: 'Dos', maxPuntos: 6, criteriosIds: ['k2'] }] },
        { id: 'ns-t2', titulo: 'Otra evaluación', tipo: 'rubrica', materiaId: m, trimestre: '2', rubrica: [{ id: 'i1', nombre: 'X', niveles: niv, criteriosOficialesIds: ['k1'] }] });
      appState.evaluaciones.push(
        { id: 'ns-v1', actividadId: 'ns-r1', alumnoId: 'ns-a1', puntuaciones: { i1: 8, i2: 6 }, notaFinal: 7 },
        { id: 'ns-v2', actividadId: 'ns-r1', alumnoId: 'ns-a2', puntuaciones: { i1: 0.5, i2: 7 }, notaFinal: 3.75 },
        { id: 'ns-v3', actividadId: 'ns-r1', alumnoId: 'ns-a3', puntuaciones: { i1: 0, i2: 0 }, notaFinal: 0, estadoEvaluacion: 'no_entregada' },   // v2.57: como la deja «No entregado» (mínimos)
        { id: 'ns-v4', actividadId: 'ns-r1', alumnoId: 'ns-a4', puntuaciones: { i1: 9, i2: 9 }, notaFinal: 9 },
        { id: 'ns-v5', actividadId: 'ns-e1', alumnoId: 'ns-a1', puntuacionesEjercicios: { e1: 3, e2: 6 }, notaFinal: 9 },
        { id: 'ns-v6', actividadId: 'ns-t2', alumnoId: 'ns-a1', puntuaciones: { i1: 5 }, notaFinal: 5 });
      document.getElementById('filtro-actividad-materia').value = m;
      document.getElementById('filtro-actividad-trimestre').value = '1';
      openModalNotasSeneca();
      const o = {};
      o.abierto = !document.getElementById('modal-notas-seneca').classList.contains('hidden');
      o.filas = [...document.querySelectorAll('#notsen-tabla tbody tr')].map(tr => tr.textContent.replace(/\s+/g, ' ').trim());
      o.marcadas = document.querySelectorAll('#notsen-tabla input[type=checkbox]:checked').length;
      o.contador = document.getElementById('notsen-contador').textContent;
      o.avisos = document.getElementById('notsen-avisos').textContent.replace(/\s+/g, ' ');
      o.boton = document.getElementById('btn-preparar-notsen').disabled;
      o.grupo = document.getElementById('notsen-grupo').textContent;
      o.minimo1 = document.getElementById('notsen-minimo1').checked;
      // v2.37: sin «Enviar como 1», la nota menor que 1 no se envía
      document.getElementById('notsen-minimo1').checked = false;
      analizarNotasSeneca(false);
      o.sinMinimo = { contador: document.getElementById('notsen-contador').textContent, avisos: document.getElementById('notsen-avisos').textContent.replace(/\s+/g, ' '),
        notas: JSON.stringify(estadoNotasSeneca.filas.find(f => f.act.id === 'ns-r1').an.notas), marcadas: document.querySelectorAll('#notsen-tabla input[type=checkbox]:checked').length };
      document.getElementById('notsen-minimo1').checked = true;
      analizarNotasSeneca(false);
      o.contadorOtraVez = document.getElementById('notsen-contador').textContent;
      // v2.57: «Enviar también las No entregada» viene marcada; desmarcada, como antes (no se envían y se avisa en rojo)
      o.noEntMarcada = document.getElementById('notsen-noentregadas').checked;
      document.getElementById('notsen-noentregadas').checked = false;
      analizarNotasSeneca(false);
      o.sinNoEnt = { contador: document.getElementById('notsen-contador').textContent, avisos: document.getElementById('notsen-avisos').textContent.replace(/\s+/g, ' '),
        rojo: !!document.querySelector('#notsen-avisos details.bg-rose-50'), notas: JSON.stringify(estadoNotasSeneca.filas.find(f => f.act.id === 'ns-r1').an.notas.map(n => n.alumnoId)) };
      document.getElementById('notsen-noentregadas').checked = true;
      analizarNotasSeneca(false);
      // Informes: la refactorización no cambia la nota por criterio
      const inf = calcularNotasCriteriosAlumno('ns-a1', m, '1');
      o.informe = { k1: inf.k1 && inf.k1.media, k2: inf.k2 && inf.k2.media, k3: inf.k3 && inf.k3.media };
      return o;
    });
    ok(notas.abierto && notas.filas.filter(f => /Práctica redes|Examen tema 1/.test(f)).length === 2 && !notas.filas.some(f => /Otra evaluación/.test(f)) && notas.marcadas === 2 && /Notas por criterio que se enviarán: 8/.test(notas.contador) && !notas.boton && /alumnos \(pruebas\)/.test(notas.grupo),
      'Notas Séneca: el asistente lista las actividades de la evaluación y cuenta las notas que se enviarán', JSON.stringify(notas));
    ok(/sin vincular con Séneca: 1/.test(notas.avisos) && /DIG\.9\.9\.9/.test(notas.avisos) && /menores que 1 que se enviarán como 1: 1/.test(notas.avisos) && /No entregadas que se enviarán: 1/.test(notas.avisos) && /Prueba Tres/.test(notas.avisos),
      'Notas Séneca: avisa de criterios sin vincular, notas menores que 1 (se envían como 1) y no entregadas', notas.avisos);
    ok(notas.minimo1 && /que se enviarán: 7/.test(notas.sinMinimo.contador) && /menores que 1 que no se envían: 1/.test(notas.sinMinimo.avisos) && notas.sinMinimo.notas === JSON.stringify([{ alumnoId: '1000001', criterios: { 15562: 8, 15568: 6 } }, { alumnoId: '1000002', criterios: { 15568: 7 } }, { alumnoId: '1000003', criterios: { 15562: 1, 15568: 1 } }]) && notas.sinMinimo.marcadas === 2 && /que se enviarán: 8/.test(notas.contadorOtraVez),
      'Notas Séneca: «Enviar como 1» viene marcada; desmarcada, la nota menor que 1 no se envía y se avisa', JSON.stringify([notas.minimo1, notas.sinMinimo, notas.contadorOtraVez]));
    ok(notas.noEntMarcada && /que se enviarán: 6/.test(notas.sinNoEnt.contador) && /No entregadas que no se envían: 1/.test(notas.sinNoEnt.avisos) && /media de Séneca saldrá más alta/.test(notas.sinNoEnt.avisos) && notas.sinNoEnt.rojo
      && notas.sinNoEnt.notas === '["1000001","1000002"]', 'Notas Séneca: las no entregadas se envían de serie; desmarcando la casilla no se envían y se avisa', JSON.stringify(notas.sinNoEnt));
    ok(notas.informe.k1 === 7.75 && notas.informe.k2 === 10 && notas.informe.k3 === 6, 'Notas Séneca: los informes calculan igual que antes', JSON.stringify(notas.informe));
    const pedir = () => pagina.evaluate(() => new Promise(res => {
      const id = 'pedir-' + Math.random();
      const t = setTimeout(() => res(null), 3000);
      function f(ev) { if (ev.data && ev.data.tipo === 'edueval-seneca/notas' && ev.data.id === id) { clearTimeout(t); window.removeEventListener('message', f); res(ev.data); } }
      window.addEventListener('message', f);
      window.postMessage({ tipo: 'edueval-seneca/pedir-notas', id }, '*');
    }));
    const sinPreparar = await pedir();
    await pagina.evaluate(() => prepararNotasSeneca());
    const paquete = await pedir();
    const paq = paquete && paquete.datos;
    const porRef = ref => paq && paq.actividades.find(a => a.ref === ref);
    ok(sinPreparar?.ok === false && /Preparar para la extensión/.test(sinPreparar.error) && paquete?.ok === true && paq.formato === 'edueval-seneca-notas' && paq.grupoId === '30000001' && paq.trimestre === '1' && paq.entorno === 'formacion' && paq.actividades.length === 2,
      'Notas Séneca: la extensión solo recibe notas después de «Preparar»', JSON.stringify(sinPreparar));
    ok(JSON.stringify(porRef('ns-r1')?.notas) === JSON.stringify([{ alumnoId: '1000001', criterios: { 15562: 8, 15568: 6 } }, { alumnoId: '1000002', criterios: { 15562: 1, 15568: 7 } }, { alumnoId: '1000003', criterios: { 15562: 1, 15568: 1 } }])
      && JSON.stringify(porRef('ns-e1')?.notas) === JSON.stringify([{ alumnoId: '1000001', criterios: { 15562: 7.5, 15563: 10 } }])
      && porRef('ns-r1').descripcion === 'Práctica redes' && porRef('ns-r1').descripcionCorta === 'Práctica redes' && porRef('ns-e1').tipo === 'examen' && porRef('ns-e1').criterios.map(c => c.codigo).join() === 'DIG.4.1.1,DIG.4.1.2',
      'Notas Séneca: nota de cada criterio por actividad con identificadores de Séneca; la nota < 1 y la no entregada van como 1', JSON.stringify(paq && paq.actividades));
    ok(paq && !/Prueba (Uno|Dos|Tres)|"Ana"|Luis|Vínculo/.test(JSON.stringify(paq)), 'Notas Séneca: el paquete no lleva nombres del alumnado');
    const informe = datos => enviar({ tipo: 'edueval-seneca/resultado-notas', id: 'res-' + JSON.stringify(datos).length + Math.random(), datos });
    const malo = await informe({ paqueteId: 'otro', actividades: [] });
    const bueno = { paqueteId: paq.id, actividades: [{ ref: 'ns-r1', senecaActividadId: '12345678', escritas: 2, iguales: 0, conflictos: 0, omitidas: 0, errores: [] }, { ref: 'ns-e1', senecaActividadId: '', escritas: 0, iguales: 0, conflictos: 0, omitidas: 1, errores: ['x'] }, { ref: 'ajena', senecaActividadId: '1' }] };
    const msgBueno = { tipo: 'edueval-seneca/resultado-notas', id: 'res-bueno', datos: bueno };
    const acuseBueno = await enviar(msgBueno);
    const reintento = await enviar(msgBueno);
    const anotado = await pagina.evaluate(() => {
      const r1 = appState.actividades.find(a => a.id === 'ns-r1'), e1 = appState.actividades.find(a => a.id === 'ns-e1');
      const copia = JSON.parse(JSON.stringify(appState));
      return { r1: r1.seneca, e1: e1.seneca || null, ajena: appState.actividades.some(a => a.seneca && a.seneca.actividadId === '1'),
        enviada: [...document.querySelectorAll('#notsen-tabla tbody tr')].find(tr => /Práctica redes/.test(tr.textContent))?.textContent.includes('Enviada'),
        copiaValida: validarDatosBackup(copia).valido, copiaConserva: normalizarEstado(copia).actividades.find(a => a.id === 'ns-r1').seneca?.actividadId };
    });
    ok(malo?.ok === false && /no corresponde/.test(malo.error) && acuseBueno?.ok === true && reintento?.ok === true && anotado.r1?.actividadId === '12345678' && anotado.r1.grupoId === '30000001' && anotado.r1.trimestre === '1'
      && anotado.r1.entorno === 'formacion' && anotado.r1.notas === 2 && /^\d{4}-\d{2}-\d{2}$/.test(anotado.r1.enviado) && anotado.e1 === null && !anotado.ajena && anotado.enviada,
      'Notas Séneca: el informe de la extensión anota cada actividad enviada y rechaza informes ajenos', JSON.stringify([malo, acuseBueno, reintento, anotado]));
    ok(anotado.copiaValida && anotado.copiaConserva === '12345678', 'Notas Séneca: las copias de seguridad conservan el vínculo de la actividad', JSON.stringify(anotado));
    await pagina.evaluate(() => prepararNotasSeneca());
    const p2 = await pedir();
    const repetida = await pagina.evaluate(() => {
      appState.actividades.find(a => a.id === 'ns-e1').titulo = 'Práctica redes';
      analizarNotasSeneca(true);
      return { avisos: document.getElementById('notsen-avisos').textContent, boton: document.getElementById('btn-preparar-notsen').disabled };
    });
    ok(p2?.ok && p2.datos.actividades.find(a => a.ref === 'ns-r1').senecaActividadId === '12345678' && /mismo nombre/.test(repetida.avisos) && repetida.boton,
      'Notas Séneca: recuerda la actividad ya creada y no deja enviar dos con el mismo nombre', JSON.stringify(repetida));
    await pagina.evaluate(() => { appState.actividades.find(a => a.id === 'ns-e1').titulo = 'Examen tema 1'; closeModals(); });

    // ===== Empezar un curso nuevo (v2.39): usa los datos inventados de las pruebas anteriores y los restaura al final =====
    const cnInicial = await pagina.evaluate(() => {
      window.__cnGuardado = JSON.parse(JSON.stringify(appState));
      const r = recuentoCursoNuevo();
      openModalCursoNuevo();
      const visible = id => { const el = document.getElementById(id); return !!el && el.offsetParent !== null; };
      return { r, abierto: !document.getElementById('modal-curso-nuevo').classList.contains('hidden'), tarjeta: !!document.getElementById('btn-abrir-curso-nuevo'),
        bloqueado: document.getElementById('btn-cn-empezar').disabled, resumen: document.getElementById('cn-resumen').textContent,
        casillasSeneca: visible('cn-quitar-seneca-actividades') && visible('cn-conservar-seneca-criterios'), borrarAct: document.getElementById('cn-borrar-actividades').checked };
    });
    ok(cnInicial.tarjeta && cnInicial.abierto && cnInicial.bloqueado && cnInicial.r.alumnos > 0 && cnInicial.r.calificaciones > 0 && cnInicial.r.actividadesSeneca > 0 && cnInicial.r.criteriosSeneca > 0
      && cnInicial.resumen.includes(cnInicial.r.alumnos + ' alumnos') && cnInicial.resumen.includes(cnInicial.r.calificaciones + ' calificaciones') && cnInicial.casillasSeneca && !cnInicial.borrarAct,
      'Curso nuevo: el asistente muestra lo que se borra, las opciones de Séneca y no deja borrar sin copia', JSON.stringify(cnInicial));
    const cnSinCopia = await pagina.evaluate(async () => { await empezarCursoNuevo(); return { alumnos: appState.alumnos.length, confirmacion: !document.getElementById('modal-confirmacion-app').classList.contains('hidden') }; });
    ok(cnSinCopia.alumnos === cnInicial.r.alumnos && !cnSinCopia.confirmacion, 'Curso nuevo: sin descargar la copia no se borra nada', JSON.stringify(cnSinCopia));
    const [cnDescarga] = await Promise.all([pagina.waitForEvent('download', { timeout: 10000 }), pagina.click('#btn-cn-copia')]);
    const cnArchivo = JSON.parse(fs.readFileSync(await cnDescarga.path(), 'utf8'));
    await pagina.waitForFunction(() => !document.getElementById('btn-cn-empezar').disabled, null, { timeout: 5000 });
    ok(/^EduEval_curso_terminado_\d{4}-\d{2}-\d{2}\.json$/.test(cnDescarga.suggestedFilename()) && !!cnArchivo._encrypted,
      'Curso nuevo: descarga la copia cifrada del curso que termina y entonces deja continuar', cnDescarga.suggestedFilename());
    await pagina.click('#btn-cn-empezar');
    await pagina.waitForSelector('#modal-confirmacion-app:not(.hidden)', { timeout: 5000 });
    const cnMensaje = await pagina.textContent('#confirm-app-mensaje');
    await pagina.evaluate(() => cerrarConfirmacionApp(false));
    await pagina.waitForTimeout(100);
    const cnCancelado = await pagina.evaluate(() => appState.alumnos.length);
    ok(cnMensaje.includes(cnInicial.r.alumnos + ' alumnos') && cnMensaje.includes(cnInicial.r.calificaciones + ' calificaciones') && /vínculo con Séneca de \d+ actividades/.test(cnMensaje) && cnCancelado === cnInicial.r.alumnos,
      'Curso nuevo: la confirmación da los recuentos y cancelar no borra nada', cnMensaje);
    await pagina.click('#btn-cn-empezar');
    await pagina.waitForSelector('#modal-confirmacion-app:not(.hidden)', { timeout: 5000 });
    await pagina.click('#btn-confirm-app-aceptar');
    await pagina.waitForFunction(() => appState.alumnos.length === 0, null, { timeout: 5000 });
    const cnHecho = await pagina.evaluate(async () => {
      await saveState(true);
      const punto = obtenerPuntosRestauracion()[0];
      const persistido = JSON.parse(JSON.stringify(ultimoEstadoPersistido || {}));
      return { r: recuentoCursoNuevo(), punto: punto?.motivo, puntoAlumnos: punto?.data?.alumnos?.length, cerrado: document.getElementById('modal-curso-nuevo').classList.contains('hidden'),
        persistidoAlumnos: (persistido.alumnos || []).length, filas: document.querySelectorAll('#tabla-alumnos-body [data-action="borrar-alumno"]').length };
    });
    ok(cnHecho.r.alumnos === 0 && cnHecho.r.calificaciones === 0 && cnHecho.r.materias === cnInicial.r.materias && cnHecho.r.criterios === cnInicial.r.criterios
      && cnHecho.r.actividades === cnInicial.r.actividades && cnHecho.cerrado && cnHecho.persistidoAlumnos === 0 && cnHecho.filas === 0,
      'Curso nuevo: borra alumnado y calificaciones, conserva materias, criterios y actividades y lo guarda', JSON.stringify(cnHecho));
    ok(cnHecho.r.actividadesSeneca === 0 && cnHecho.r.criteriosSeneca === cnInicial.r.criteriosSeneca && cnHecho.punto === 'Antes de empezar un curso nuevo' && cnHecho.puntoAlumnos === cnInicial.r.alumnos,
      'Curso nuevo: quita el vínculo Séneca de las actividades, conserva el de los criterios y deja un punto de restauración con el curso anterior', JSON.stringify(cnHecho));
    // Opciones contrarias: borrar también las actividades y quitar el vínculo de los criterios
    await pagina.evaluate(async () => { appState = normalizarEstado(window.__cnGuardado); await saveState(true); updateAllViews(); openModalCursoNuevo(); });
    await Promise.all([pagina.waitForEvent('download', { timeout: 10000 }), pagina.click('#btn-cn-copia')]);
    await pagina.waitForFunction(() => !document.getElementById('btn-cn-empezar').disabled, null, { timeout: 5000 });
    await pagina.check('#cn-borrar-actividades');
    await pagina.uncheck('#cn-conservar-seneca-criterios');
    const cnResumen2 = await pagina.textContent('#cn-resumen');
    await pagina.click('#btn-cn-empezar');
    await pagina.waitForSelector('#modal-confirmacion-app:not(.hidden)', { timeout: 5000 });
    await pagina.click('#btn-confirm-app-aceptar');
    await pagina.waitForFunction(() => appState.alumnos.length === 0, null, { timeout: 5000 });
    const cnOpciones = await pagina.evaluate(() => recuentoCursoNuevo());
    ok(cnOpciones.actividades === 0 && cnOpciones.criteriosSeneca === 0 && cnOpciones.criterios === cnInicial.r.criterios && cnOpciones.materias === cnInicial.r.materias
      && /Se borra.*actividades con sus rúbricas.*Se conserva/.test(cnResumen2),
      'Curso nuevo: con las otras opciones borra también las actividades y quita el vínculo de los criterios', JSON.stringify(cnOpciones) + ' ' + cnResumen2);
    await pagina.evaluate(async () => { appState = normalizarEstado(window.__cnGuardado); delete window.__cnGuardado; await saveState(true); updateAllViews(); closeModals(); });
    // ===== Borrar varios alumnos a la vez (v2.40). Nombres inventados; se restaura el estado al final =====
    const bvInicio = await pagina.evaluate(() => {
      window.__bvGuardado = JSON.parse(JSON.stringify(appState));
      const m = appState.materias[0].id;
      appState.alumnos.push({ id: 'bv-1', nombre: 'Otro', apellidos: 'Grupo Uno', grupo: 'ZZ', materiaId: m }, { id: 'bv-2', nombre: 'Otra', apellidos: 'Grupo Dos', grupo: 'ZZ', materiaId: m });
      appState.evaluaciones.push({ id: 'bv-v1', actividadId: 'ns-r1', alumnoId: 'bv-1', puntuaciones: { i1: 5, i2: 5 }, notaFinal: 5 });
      document.getElementById('filtro-alumno-materia').value = ''; document.getElementById('busqueda-alumno').value = '';
      renderAlumnado(); document.getElementById('filtro-alumno-grupo').value = ''; renderAlumnado();
      const caja = id => document.querySelector(`.chk-alumno-item[value="${id}"]`);
      const o = { cabeceras: document.querySelectorAll('#tabla-alumnos-body').length && document.querySelector('#tabla-alumnos-body').closest('table').querySelectorAll('thead th').length,
        celdas: document.querySelector('#tabla-alumnos-body tr').children.length, ocultoAlEmpezar: document.getElementById('btn-borrar-alumnos-seleccionados').classList.contains('hidden') };
      caja('ns-a1').click(); caja('bv-1').click();
      const todos = document.getElementById('chk-select-all-alumnos');
      o.cuenta = document.getElementById('count-borrar-alumnos').textContent; o.visible = !document.getElementById('btn-borrar-alumnos-seleccionados').classList.contains('hidden'); o.indeterminado = todos.indeterminate;
      document.getElementById('filtro-alumno-grupo').value = '4A'; renderAlumnado();
      o.trasFiltrar = document.getElementById('count-borrar-alumnos').textContent; o.sigueMarcado = caja('ns-a1')?.checked;
      todos.click();
      o.filas4A = document.querySelectorAll('.chk-alumno-item').length; o.trasTodos = document.getElementById('count-borrar-alumnos').textContent; o.todosMarcado = todos.checked;
      o.calif4A = appState.evaluaciones.filter(e => appState.alumnos.some(a => a.id === e.alumnoId && a.grupo === '4A')).length;
      o.total = appState.alumnos.length;
      return o;
    });
    ok(bvInicio.cabeceras === bvInicio.celdas && bvInicio.ocultoAlEmpezar && bvInicio.cuenta === '2' && bvInicio.visible && bvInicio.indeterminado,
      'Borrar varios: casilla por fila, botón «Borrar seleccionados (N)» con la cuenta y casilla de cabecera a medias', JSON.stringify(bvInicio));
    ok(bvInicio.trasFiltrar === '1' && bvInicio.sigueMarcado && bvInicio.filas4A > 1 && bvInicio.trasTodos === String(bvInicio.filas4A) && bvInicio.todosMarcado,
      'Borrar varios: al filtrar se desmarca lo oculto y la cabecera marca solo lo que se ve', JSON.stringify(bvInicio));
    await pagina.evaluate(() => { window.__bv = eliminarAlumnosSeleccionados(); });
    await pagina.waitForSelector('#modal-confirmacion-app:not(.hidden)', { timeout: 5000 });
    const bvMensaje = await pagina.textContent('#confirm-app-mensaje');
    await pagina.evaluate(async () => { cerrarConfirmacionApp(false); await window.__bv; });
    const bvCancelado = await pagina.evaluate(() => appState.alumnos.length);
    ok(bvMensaje.includes(bvInicio.filas4A + ' alumnos') && bvMensaje.includes(bvInicio.calif4A + ' calificaciones') && bvCancelado === bvInicio.total,
      'Borrar varios: la confirmación cuenta alumnos y calificaciones, y cancelar no borra nada', bvMensaje);
    await pagina.evaluate(() => { window.__bv = eliminarAlumnosSeleccionados(); });
    await pagina.waitForSelector('#modal-confirmacion-app:not(.hidden)', { timeout: 5000 });
    await pagina.click('#btn-confirm-app-aceptar');
    const bvHecho = await pagina.evaluate(async () => {
      await window.__bv; delete window.__bv;
      const persistido = JSON.parse(JSON.stringify(ultimoEstadoPersistido || {}));
      return { quedan4A: appState.alumnos.filter(a => a.grupo === '4A').length, otros: appState.alumnos.filter(a => a.id.startsWith('bv-')).length, total: appState.alumnos.length,
        califHuerfanas: appState.evaluaciones.filter(e => !appState.alumnos.some(a => a.id === e.alumnoId)).length, califOtro: appState.evaluaciones.some(e => e.id === 'bv-v1'),
        punto: obtenerPuntosRestauracion()[0]?.motivo, puntoTotal: obtenerPuntosRestauracion()[0]?.data?.alumnos?.length,
        oculto: document.getElementById('btn-borrar-alumnos-seleccionados').classList.contains('hidden'), persistido: (persistido.alumnos || []).length };
    });
    ok(bvHecho.quedan4A === 0 && bvHecho.otros === 2 && bvHecho.total === bvInicio.total - bvInicio.filas4A && bvHecho.califHuerfanas === 0 && bvHecho.califOtro && bvHecho.persistido === bvHecho.total,
      'Borrar varios: borra solo lo seleccionado con sus calificaciones y lo guarda', JSON.stringify(bvHecho));
    ok(bvHecho.punto === 'Antes de borrar ' + bvInicio.filas4A + ' alumnos' && bvHecho.puntoTotal === bvInicio.total && bvHecho.oculto,
      'Borrar varios: deja antes un punto de restauración y oculta el botón al terminar', JSON.stringify(bvHecho));
    await pagina.evaluate(async () => { appState = normalizarEstado(window.__bvGuardado); delete window.__bvGuardado; await saveState(true); document.getElementById('filtro-alumno-grupo').value = ''; updateAllViews(); });

    // ===== Asignar criterios a la rúbrica en una tabla (v2.42). Datos inventados; se restaura el estado al final =====
    const acInicio = await pagina.evaluate(() => {
      window.__acGuardado = JSON.parse(JSON.stringify(appState));
      const mat = appState.materias[0].id;
      appState.criterios = [
        { id: 'acA', codigo: 'AC.1', materiaId: mat, enunciado: 'Criterio A de prueba' },
        { id: 'acB', codigo: 'AC.2', materiaId: mat, enunciado: 'Criterio B de prueba' },
        { id: 'acC', codigo: 'AC.3', materiaId: mat, enunciado: 'Criterio C de prueba' },
        { id: 'acI', codigo: 'AC.OLD', materiaId: mat, enunciado: 'Inactivo', estado: 'inactivo' }];
      const niveles = [{ puntos: 0, desc: 'Mal' }, { puntos: 10, desc: 'Bien' }];
      appState.actividades = [{ id: 'AC', materiaId: mat, titulo: 'Rúbrica para asignar', tipo: 'actividad', trimestre: '1', rubrica: [
        { id: 'ac-i1', nombre: 'Análisis', peso: 50, criteriosOficialesIds: ['acA', 'acI'], niveles },
        { id: 'ac-i2', nombre: 'Presentación', peso: 30, criteriosOficialesIds: ['acA', 'acB'], pesosCriterios: { acA: 10, acB: 20 }, niveles },
        { id: 'ac-i3', nombre: 'Sin criterio', peso: 20, criteriosOficialesIds: [], niveles }] }];
      appState.evaluaciones = [];
      abrirEditorRubrica('AC');
      const btn = document.getElementById('btn-asignar-criterios-rubrica');
      const o = { boton: !!btn && /Asignar Criterios a Rúbrica/.test(btn.textContent) };
      btn.click();
      const panel = document.getElementById('panel-asignar-criterios-rubrica');
      o.visible = !panel.classList.contains('hidden');
      o.filas = panel.querySelectorAll('tbody tr').length;
      o.columnas = [...panel.querySelectorAll('thead th')].map(th => th.textContent.trim());
      o.marcadas = [...panel.querySelectorAll('tbody input[type=checkbox]')].filter(c => c.checked).map(c => c.dataset.fila + ':' + c.dataset.col);
      o.titulo = panel.querySelector('thead th[title]')?.title;
      o.resumen = document.getElementById('resumen-asignar-criterios-rubrica').textContent.replace(/\s+/g, ' ');
      const caja = (f, c) => panel.querySelector(`input[data-fila="${f}"][data-col="${c}"]`);
      caja(0, 'acA').click(); caja(0, 'acC').click(); caja(2, 'acB').click();
      o.cuenta0 = panel.querySelector('[data-cuenta="0"]').textContent;
      o.resumen2 = document.getElementById('resumen-asignar-criterios-rubrica').textContent.replace(/\s+/g, ' ');
      o.sinAplicar = JSON.stringify(tempRubricaEditorState.map(it => it.criteriosOficialesIds));
      document.getElementById('btn-aplicar-asignar-criterios').click();
      o.panelOculto = panel.classList.contains('hidden');
      o.rub = JSON.parse(JSON.stringify(tempRubricaEditorState));
      o.guardada = JSON.stringify(appState.actividades[0].rubrica.map(it => it.criteriosOficialesIds));
      o.casillasEditor = [...document.querySelectorAll('#lista-criterios-rubrica-editor input[type=checkbox]')].filter(c => c.checked).length;
      return o;
    });
    ok(acInicio.boton && acInicio.visible && acInicio.filas === 3 && JSON.stringify(acInicio.columnas) === '["Ítem de la rúbrica","AC.1","AC.2","AC.3","Nº"]' && /Criterio A de prueba/.test(acInicio.titulo || ''),
      'Asignar criterios: el botón abre una tabla con los ítems y solo los criterios activos (con su enunciado)', JSON.stringify(acInicio));
    ok(JSON.stringify(acInicio.marcadas) === '["0:acA","1:acA","1:acB"]' && /Ítems sin ningún criterio \(1\): 3\. Sin criterio/.test(acInicio.resumen) && /no evalúa ningún ítem \(1\): AC\.3/.test(acInicio.resumen),
      'Asignar criterios: salen marcados los vínculos que ya hay y avisa de ítems sin criterio y criterios sin ítem', JSON.stringify(acInicio));
    ok(acInicio.cuenta0 === '1' && /Todos los ítems tienen al menos un criterio/.test(acInicio.resumen2) && acInicio.sinAplicar === '[["acA","acI"],["acA","acB"],[]]',
      'Asignar criterios: marcar actualiza la cuenta y el resumen sin tocar la rúbrica hasta aplicar', JSON.stringify(acInicio));
    ok(JSON.stringify(acInicio.rub.map(it => it.criteriosOficialesIds)) === '[["acI","acC"],["acA","acB"],["acB"]]' && acInicio.rub[1].pesosCriterios?.acB === 20 && acInicio.panelOculto,
      'Asignar criterios: «Aplicar» pasa las marcas al editor, conserva el vínculo con un criterio inactivo y el reparto del ítem sin cambios', JSON.stringify(acInicio.rub));
    ok(acInicio.guardada === '[["acA","acI"],["acA","acB"],[]]' && acInicio.casillasEditor === 4,
      'Asignar criterios: no se guarda nada hasta «Guardar Rúbrica» y el editor muestra las casillas nuevas', JSON.stringify(acInicio));

    const acCambio = await pagina.evaluate(() => {
      abrirPanelAsignarCriteriosRubrica();
      document.querySelector('#panel-asignar-criterios-rubrica input[data-fila="0"][data-col="acA"]').click();
      tempRubricaEditorState = JSON.parse(JSON.stringify(tempRubricaEditorState)); // como si se hubiera importado o copiado otra rúbrica
      const antes = JSON.stringify(tempRubricaEditorState.map(it => it.criteriosOficialesIds));
      aplicarAsignarCriteriosRubrica();
      return { antes, despues: JSON.stringify(tempRubricaEditorState.map(it => it.criteriosOficialesIds)), oculto: document.getElementById('panel-asignar-criterios-rubrica').classList.contains('hidden'),
        aviso: document.getElementById('toast-container').textContent.replace(/\s+/g, ' ') };
    });
    ok(acCambio.antes === acCambio.despues && acCambio.oculto && /La rúbrica ha cambiado/.test(acCambio.aviso),
      'Asignar criterios: si la rúbrica cambia con la tabla abierta, no aplica nada y lo avisa', JSON.stringify(acCambio));

    let acPeticion = null;
    await pagina.route('https://generativelanguage.googleapis.com/**', async ruta => {
      acPeticion = ruta.request().postData() || '';
      const propuesta = { items: [{ id: 'R1', criteriosOficialesIds: ['acA', 'acB', 'INVENTADO'] }, { id: 'R3', criteriosOficialesIds: ['acC'] }] };
      await ruta.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(propuesta) }] } }] }) });
    });
    await pagina.evaluate(() => {
      appState.apiConfig = { ...(appState.apiConfig || {}), apiKey: 'clave-de-prueba' };
      abrirPanelAsignarCriteriosRubrica();
      window.__acIA = sugerirAsignacionCriteriosIA();
    });
    await pagina.waitForSelector('#modal-confirmacion-app:not(.hidden)', { timeout: 5000 });
    const acMensajeIA = await pagina.textContent('#confirm-app-mensaje');
    await pagina.click('#btn-confirm-app-aceptar');
    const acIA = await pagina.evaluate(async () => {
      await window.__acIA; delete window.__acIA;
      const panel = document.getElementById('panel-asignar-criterios-rubrica');
      const o = { marcadas: [...panel.querySelectorAll('tbody input[type=checkbox]')].filter(c => c.checked).map(c => c.dataset.fila + ':' + c.dataset.col),
        sinAplicar: JSON.stringify(tempRubricaEditorState.map(it => it.criteriosOficialesIds)), aviso: document.getElementById('toast-container').textContent.replace(/\s+/g, ' ') };
      cancelarAsignarCriteriosRubrica();
      return o;
    });
    await pagina.unroute('https://generativelanguage.googleapis.com/**');
    ok(/Revisar antes de enviar|Se enviará a Google Gemini/.test(acMensajeIA) && /Análisis/.test(acPeticion || '') && /AC\.3/.test(acPeticion || '') && !/clave-de-prueba/.test(acPeticion || ''),
      'Asignar criterios con IA: enseña antes lo que envía (ítems y criterios) y lo envía a Gemini', acMensajeIA.slice(0, 200));
    ok(JSON.stringify(acIA.marcadas) === '["0:acA","0:acB","1:acA","1:acB","2:acC"]' && acIA.sinAplicar === '[["acI","acC"],["acA","acB"],["acB"]]' && /descartado 1/.test(acIA.aviso),
      'Asignar criterios con IA: la propuesta solo rellena la tabla, descarta códigos inventados y deja como estaba el ítem sin respuesta', JSON.stringify(acIA));
    await pagina.evaluate(async () => { appState = normalizarEstado(window.__acGuardado); delete window.__acGuardado; await saveState(true); closeModals(); updateAllViews(); });

    // ===== Nota final por competencias o por criterios (v2.43). Datos inventados; se restaura el estado al final =====
    const nf = await pagina.evaluate(async () => {
      window.__nfGuardado = JSON.parse(JSON.stringify(appState));
      appState.materias.push({ id: 'nf-m', nombre: 'Materia NF', curso: '4º' });
      const c = (id, comp, peso) => ({ id, codigo: id.toUpperCase(), materiaId: 'nf-m', competencia: comp, enunciado: 'Criterio ' + id, ...(peso ? { peso } : {}) });
      appState.criterios.push(c('nf1', 'CE1'), c('nf2', 'CE1'), c('nf3', 'CE2'));
      const crits = appState.criterios.filter(x => x.materiaId === 'nf-m');
      const notas = { nf1: { media: 4, mediaExacta: 4 }, nf2: { media: 4, mediaExacta: 4 }, nf3: { media: 9, mediaExacta: 9 } };
      const o = {};
      o.porDefecto = calcularDesgloseCompetenciasLOMLOE(crits, notas);
      o.forzado = calcularDesgloseCompetenciasLOMLOE(crits, notas, 'criterios').mediaFinal;
      appState.criterios.find(x => x.id === 'nf1').peso = 75; appState.criterios.find(x => x.id === 'nf2').peso = 25;
      const notasPeso = { nf1: { media: 2, mediaExacta: 2 }, nf2: { media: 6, mediaExacta: 6 }, nf3: { media: 9, mediaExacta: 9 } };
      o.pesoComp = calcularDesgloseCompetenciasLOMLOE(crits, notasPeso, 'competencias').mediaFinal;
      o.pesoCrit = calcularDesgloseCompetenciasLOMLOE(crits, notasPeso, 'criterios').mediaFinal;
      delete appState.criterios.find(x => x.id === 'nf1').peso; delete appState.criterios.find(x => x.id === 'nf2').peso;
      // Ventana de la materia: vista previa del cambio y guardado
      appState.alumnos.push({ id: 'nf-a1', nombre: 'Uno', apellidos: 'Prueba', grupo: 'NF', materiaId: 'nf-m' }, { id: 'nf-a2', nombre: 'Dos', apellidos: 'Prueba', grupo: 'NF', materiaId: 'nf-m' });
      const original = calcularNotasCriteriosAlumno;
      calcularNotasCriteriosAlumno = (alId) => alId === 'nf-a1' ? notas : { nf1: { media: 6, mediaExacta: 6 }, nf2: { media: 6, mediaExacta: 6 }, nf3: { media: 6, mediaExacta: 6 } };
      try {
        populateSelectOptions(); document.getElementById('filtro-materia-criterios').value = 'nf-m'; renderCriterios();
        editarMateriaSeleccionada();
        o.selectInicial = document.getElementById('mat-calculo-final').value;
        o.previaOculta = document.getElementById('mat-calculo-final-previa').classList.contains('hidden');
        document.getElementById('mat-calculo-final').value = 'criterios';
        document.getElementById('mat-calculo-final').dispatchEvent(new Event('change', { bubbles: true }));
        o.previa = document.getElementById('mat-calculo-final-previa').textContent.replace(/\s+/g, ' ');
        await guardarMateria();
        o.guardado = appState.materias.find(m => m.id === 'nf-m').calculoNotaFinal;
        o.persistido = (ultimoEstadoPersistido?.materias || []).find(m => m.id === 'nf-m')?.calculoNotaFinal;
        o.desglose = calcularDesgloseCompetenciasLOMLOE(crits, notas);
        renderCriterios();
        o.banner = document.getElementById('badge-suma-pesos-criterios').innerText;
        editarMateriaSeleccionada();
        o.selectGuardado = document.getElementById('mat-calculo-final').value;
        document.getElementById('mat-calculo-final').value = 'competencias';
        await guardarMateria();
        o.vuelta = Object.prototype.hasOwnProperty.call(appState.materias.find(m => m.id === 'nf-m'), 'calculoNotaFinal');
        o.vueltaMedia = calcularMediaPonderadaLOMLOE(crits, notas);
      } finally { calcularNotasCriteriosAlumno = original; }
      return o;
    });
    ok(nf.porDefecto.modo === 'competencias' && casi(nf.porDefecto.mediaFinal, 6.5) && casi(nf.forzado, 5.67),
      'Nota final: por defecto se sigue calculando por competencias (6,5); por criterios da la media de los criterios (5,67)', JSON.stringify(nf.porDefecto.mediaFinal) + ' ' + nf.forzado);
    ok(casi(nf.pesoComp, 6) && casi(nf.pesoCrit, 5),
      'Nota final por criterios: respeta los pesos de los criterios dentro de su competencia (75/25 -> 5,0; por competencias 6,0)', `${nf.pesoComp} ${nf.pesoCrit}`);
    ok(nf.selectInicial === 'competencias' && nf.previaOculta && /2 alumnos/.test(nf.previa) && /6,25 → 5,8[34]/.test(nf.previa) && /bajan 1/.test(nf.previa) && /de aprobado a suspenso: 0/.test(nf.previa),
      'Nota final: al elegir «por criterios» en Editar Materia se ve antes cuánto cambian las medias', nf.previa);
    ok(nf.guardado === 'criterios' && nf.persistido === 'criterios' && nf.desglose.modo === 'criterios' && casi(nf.desglose.mediaFinal, 5.67) && /por criterios/.test(nf.banner) && nf.selectGuardado === 'criterios',
      'Nota final: el cálculo «por criterios» se guarda en la materia y lo usan los informes y la vista de criterios', JSON.stringify({ g: nf.guardado, p: nf.persistido, b: nf.banner }));
    ok(nf.vuelta === false && casi(nf.vueltaMedia, 6.5), 'Nota final: volver a «por competencias» quita el ajuste y recupera la media anterior', JSON.stringify(nf));
    await pagina.evaluate(async () => { appState = normalizarEstado(window.__nfGuardado); delete window.__nfGuardado; await saveState(true); closeModals(); updateAllViews(); });
    // ===== Marcar como no entregadas las entregas que faltan (v2.44). Datos inventados; se restaura el estado al final =====
    const neInicio = await pagina.evaluate(async () => {
      window.__neGuardado = JSON.parse(JSON.stringify(appState));
      const mat = appState.materias[0].id;
      appState.criterios.push({ id: 'neC', codigo: 'NE.1', materiaId: mat, competencia: 'NE', enunciado: 'Criterio NE' });
      const rub = [{ id: 'ne-i1', nombre: 'Trabajo', peso: 100, criteriosOficialesIds: ['neC'], niveles: [{ puntos: 0, desc: 'Mal' }, { puntos: 10, desc: 'Bien' }] }];
      appState.actividades.push({ id: 'NE1', materiaId: mat, titulo: 'Tarea uno', tipo: 'actividad', trimestre: '1', grupo: 'NEG', rubrica: rub },
        { id: 'NE2', materiaId: mat, titulo: 'Tarea dos', tipo: 'actividad', trimestre: '1', grupo: 'NEG', rubrica: JSON.parse(JSON.stringify(rub)) });
      appState.alumnos.push({ id: 'ne-a1', nombre: 'Uno', apellidos: 'Inventado', grupo: 'NEG', materiaId: mat }, { id: 'ne-a2', nombre: 'Dos', apellidos: 'Inventado', grupo: 'NEG', materiaId: mat },
        { id: 'ne-a3', nombre: 'Tres', apellidos: 'Inventado', grupo: 'NEG', materiaId: mat });
      const ev = (id, act, alu, nota, extra = {}) => ({ id, actividadId: act, alumnoId: alu, materiaId: mat, puntuaciones: nota === null ? {} : { 'ne-i1': nota }, notaFinal: nota, estadoEvaluacion: nota === null ? 'sin_calificar' : 'completa', ...extra });
      appState.evaluaciones.push(ev('ne-e1', 'NE1', 'ne-a1', 8), ev('ne-e2', 'NE1', 'ne-a2', 9), ev('ne-e3', 'NE2', 'ne-a1', 6), ev('ne-e4', 'NE2', 'ne-a3', null, { observaciones: 'Revisar' }));
      await saveState(true);
      const o = { mediaAntes: calcularNotasCriteriosAlumno('ne-a2', mat, '', 'NEG').neC?.media };
      await irACorregirActividad('NE2');
      o.boton = document.getElementById('btn-no-entregadas-faltan').disabled;
      o.texto = document.getElementById('txt-no-entregadas-faltan').textContent;
      window.__ne = marcarNoEntregadasQueFaltan();
      return o;
    });
    await pagina.waitForSelector('#modal-confirmacion-app:not(.hidden)', { timeout: 5000 });
    const neMensaje = await pagina.textContent('#confirm-app-mensaje');
    await pagina.click('#btn-confirm-app-aceptar');
    const neHecho = await pagina.evaluate(async () => {
      await window.__ne; delete window.__ne;
      const mat = appState.materias[0].id;
      const de = alu => appState.evaluaciones.find(e => e.actividadId === 'NE2' && e.alumnoId === alu);
      return { a1: de('ne-a1')?.notaFinal, a1Estado: de('ne-a1')?.estadoEvaluacion, a2: de('ne-a2'), a3: de('ne-a3'), total: appState.evaluaciones.filter(e => e.actividadId === 'NE2').length,
        mediaDespues: calcularNotasCriteriosAlumno('ne-a2', mat, '', 'NEG').neC?.media, punto: obtenerPuntosRestauracion()[0]?.motivo,
        persistido: (ultimoEstadoPersistido?.evaluaciones || []).filter(e => e.actividadId === 'NE2').length,
        botonDespues: document.getElementById('btn-no-entregadas-faltan').disabled, estado: obtenerEstadoEvaluacion(de('ne-a2')) };
    });
    ok(neInicio.boton === false && /\(2\)/.test(neInicio.texto) && /2 alumnos del grupo NEG/.test(neMensaje) && /Tarea dos/.test(neMensaje),
      'No entregadas en bloque: el botón cuenta las que faltan (2) y pide confirmación', neInicio.texto + ' | ' + neMensaje);
    ok(neHecho.a1 === 6 && neHecho.a1Estado === 'completa' && neHecho.total === 3 && neHecho.a2?.notaFinal === 0 && neHecho.estado === 'no_entregada' && neHecho.a3?.notaFinal === 0 && neHecho.a3?.observaciones === 'Revisar' && neHecho.a3?.id === 'ne-e4',
      'No entregadas en bloque: pone 0 «No entregado» solo a quien no tenía nota y conserva sus observaciones', JSON.stringify(neHecho));
    ok(neInicio.mediaAntes === 9 && neHecho.mediaDespues === 4.5,
      'No entregadas en bloque: la entrega que faltaba pasa a contar como 0 en la media del criterio (9 -> 4,5)', `${neInicio.mediaAntes} -> ${neHecho.mediaDespues}`);
    ok(/Antes de marcar no entregadas: Tarea dos/.test(neHecho.punto || '') && neHecho.persistido === 3 && neHecho.botonDespues === true,
      'No entregadas en bloque: guarda antes un punto de restauración, lo guarda todo y el botón queda desactivado', JSON.stringify(neHecho));
    await pagina.evaluate(async () => { appState = normalizarEstado(window.__neGuardado); delete window.__neGuardado; await saveState(true); updateAllViews(); switchTab('dashboard'); });
    // ===== Avisos de actividades sin nota y criterios sin evaluar en los informes (v2.45). Datos inventados; se restaura al final =====
    const sn = await pagina.evaluate(() => {
      window.__snGuardado = JSON.parse(JSON.stringify(appState));
      appState.materias.push({ id: 'sn-m', nombre: 'Materia SN', curso: '4º' });
      appState.criterios.push({ id: 'snA', codigo: 'SN.A', materiaId: 'sn-m', competencia: 'CE1', enunciado: 'A' }, { id: 'snB', codigo: 'SN.B', materiaId: 'sn-m', competencia: 'CE1', enunciado: 'B' },
        { id: 'snC', codigo: 'SN.C', materiaId: 'sn-m', competencia: 'CE2', enunciado: 'C' });
      const rub = cid => [{ id: 'sn-i', nombre: 'Ítem', peso: 100, criteriosOficialesIds: [cid], niveles: [{ puntos: 0, desc: 'Mal' }, { puntos: 10, desc: 'Bien' }] }];
      appState.actividades.push({ id: 'SN1', materiaId: 'sn-m', titulo: 'Primera SN', tipo: 'actividad', trimestre: '1', rubrica: rub('snA') },
        { id: 'SN2', materiaId: 'sn-m', titulo: 'Segunda SN', tipo: 'actividad', trimestre: '1', rubrica: rub('snB') },
        { id: 'SN3', materiaId: 'sn-m', titulo: 'De otro grupo', tipo: 'actividad', trimestre: '1', grupo: 'OTRO', rubrica: rub('snA') },
        { id: 'SN4', materiaId: 'sn-m', titulo: 'Sin rúbrica', tipo: 'actividad', trimestre: '1', rubrica: [] });
      appState.alumnos.push({ id: 'sn-a1', nombre: 'Uno', apellidos: 'SN', grupo: 'SNG', materiaId: 'sn-m' }, { id: 'sn-a2', nombre: 'Dos', apellidos: 'SN', grupo: 'SNG', materiaId: 'sn-m' });
      const ev = (id, act, alu, nota) => ({ id, actividadId: act, alumnoId: alu, materiaId: 'sn-m', puntuaciones: { 'sn-i': nota }, notaFinal: nota, estadoEvaluacion: 'completa' });
      appState.evaluaciones.push(ev('sn-e1', 'SN1', 'sn-a1', 8), ev('sn-e2', 'SN1', 'sn-a2', 7), ev('sn-e3', 'SN2', 'sn-a2', 6));
      const cont = document.getElementById('informe-container');
      cont.setAttribute('data-selected-mat', 'sn-m'); cont.setAttribute('data-selected-grp', ''); cont.setAttribute('data-selected-alu', 'sn-a1');
      const trim = document.getElementById('filtro-informe-trimestre'); if (trim) trim.value = '';
      switchReportTab('alumno');
      const aviso = document.getElementById('aviso-sin-nota-ficha');
      const o = { ficha: aviso ? aviso.textContent.replace(/\s+/g, ' ') : null, fichaNoPrint: !!aviso?.classList.contains('no-print'),
        fichaSinNota: aviso?.querySelector('[data-sin-nota]')?.dataset.sinNota, fichaSinEvaluar: aviso?.querySelector('[data-sin-evaluar]')?.dataset.sinEvaluar };
      cont.setAttribute('data-selected-alu', 'sn-a2'); renderInformeView();
      o.ficha2 = document.getElementById('aviso-sin-nota-ficha')?.textContent.replace(/\s+/g, ' ') || null;
      switchReportTab('grupo');
      o.columna = [...cont.querySelectorAll('thead th')].some(th => th.textContent.trim() === 'Sin nota');
      o.celdas = [...cont.querySelectorAll('td[data-sin-nota]')].map(td => td.dataset.sinNota);
      o.grupo = document.getElementById('aviso-sin-nota-grupo')?.textContent.replace(/\s+/g, ' ') || null;
      return o;
    });
    ok(sn.fichaSinNota === '1' && /Segunda SN/.test(sn.ficha || '') && !/De otro grupo|Sin rúbrica/.test(sn.ficha || '') && sn.fichaNoPrint,
      'Avisos sin nota: la ficha avisa de la actividad sin nota del alumno (no de las de otro grupo ni sin rúbrica) y no se imprime', JSON.stringify(sn));
    ok(sn.fichaSinEvaluar === '2' && /SN\.B · SN\.C/.test(sn.ficha || '') && /SN\.C/.test(sn.ficha2 || '') && !/actividad/.test(sn.ficha2 || ''),
      'Avisos sin nota: la ficha avisa de los criterios sin evaluar, y sin actividades pendientes solo de eso', JSON.stringify(sn));
    ok(sn.columna && JSON.stringify(sn.celdas) === '["0","1"]' && /1 alumno\/a tiene actividades sin nota/.test(sn.grupo || '') && /1 en total/.test(sn.grupo || ''),
      'Avisos sin nota: la vista de grupo tiene la columna «Sin nota» y un aviso con el recuento', JSON.stringify(sn));
    await pagina.evaluate(async () => { appState = normalizarEstado(window.__snGuardado); delete window.__snGuardado; await saveState(true); const c = document.getElementById('informe-container'); ['data-selected-mat', 'data-selected-grp', 'data-selected-alu'].forEach(a => c.removeAttribute(a)); currentReportTab = 'alumno'; updateAllViews(); });

    // ===== Las tres medias en los informes (v2.49). Datos inventados; se restaura el estado al final =====
    const tm = await pagina.evaluate(() => {
      window.__tmGuardado = JSON.parse(JSON.stringify(appState));
      appState.materias.push({ id: 'tm-m', nombre: 'Materia TM', curso: '4º' });
      appState.criterios.push({ id: 'tmA', codigo: 'TM.A', materiaId: 'tm-m', competencia: 'CE1', enunciado: 'A' }, { id: 'tmB', codigo: 'TM.B', materiaId: 'tm-m', competencia: 'CE1', enunciado: 'B' },
        { id: 'tmC', codigo: 'TM.C', materiaId: 'tm-m', competencia: 'CE2', enunciado: 'C' });
      const rub = cid => [{ id: 'tm-i', nombre: 'Ítem', peso: 100, criteriosOficialesIds: [cid], niveles: [{ puntos: 0, desc: 'Mal' }, { puntos: 10, desc: 'Bien' }] }];
      const act = (id, cid, extra = {}) => ({ id, materiaId: 'tm-m', titulo: 'Tarea ' + id, tipo: 'actividad', trimestre: '1', rubrica: rub(cid), ...extra });
      appState.actividades.push(act('TM1', 'tmA'), act('TM2', 'tmB'), act('TM3', 'tmC'), act('TM5', 'tmA'), act('TM4', 'tmA', { esRecuperacion: true }));
      appState.alumnos.push({ id: 'tm-a1', nombre: 'Uno', apellidos: 'TM', grupo: 'TMG', materiaId: 'tm-m' }, { id: 'tm-a2', nombre: 'Dos', apellidos: 'TM', grupo: 'TMG', materiaId: 'tm-m' });
      const ev = (id, a, nota, estado = 'completa') => ({ id, actividadId: a, alumnoId: 'tm-a1', materiaId: 'tm-m', puntuaciones: { 'tm-i': nota }, notaFinal: nota, estadoEvaluacion: estado });
      // A = media(10, 4) = 7; B = 10; C = 0 (no entregada); la recuperación (2) no mejora A ni cuenta en la media de actividades.
      appState.evaluaciones.push(ev('tm-e1', 'TM1', 10), ev('tm-e2', 'TM2', 10), ev('tm-e3', 'TM3', 0, 'no_entregada'), ev('tm-e5', 'TM5', 4), ev('tm-e4', 'TM4', 2));
      const cont = document.getElementById('informe-container');
      cont.setAttribute('data-selected-mat', 'tm-m'); cont.setAttribute('data-selected-grp', ''); cont.setAttribute('data-selected-alu', 'tm-a1');
      const trim = document.getElementById('filtro-informe-trimestre'); if (trim) trim.value = '';
      const leerFicha = () => Object.fromEntries([...document.querySelectorAll('#tres-medias-ficha [data-media]')].map(d => [d.dataset.media, d.querySelector('strong').textContent.trim() + (/cuenta para el acta/.test(d.textContent) ? '*' : '')]));
      const leerGrupo = () => [...cont.querySelectorAll('tbody tr')].map(tr => [...tr.querySelectorAll('td[data-media]')].map(td => td.textContent.trim()).concat(tr.lastElementChild.textContent.trim()));
      const marcada = () => cont.querySelector('thead th[data-media] .fa-check')?.closest('th')?.dataset.media;
      switchReportTab('alumno');
      const o = { ficha: leerFicha() };
      switchReportTab('grupo');
      o.cabeceras = [...cont.querySelectorAll('thead th[data-media]')].map(th => th.textContent.trim());
      o.grupo = leerGrupo(); o.marcada = marcada();
      appState.materias.find(m => m.id === 'tm-m').calculoNotaFinal = 'criterios';
      renderInformeView();
      o.grupoCrit = leerGrupo(); o.marcadaCrit = marcada();
      switchReportTab('alumno'); o.fichaCrit = leerFicha();
      return o;
    });
    ok(JSON.stringify(tm.ficha) === '{"criterios":"5.67","competencias":"4.25*","actividades":"6.00"}',
      'Tres medias: la ficha muestra la media por criterios, por competencias (la que cuenta) y por actividades', JSON.stringify(tm.ficha));
    ok(tm.cabeceras.length === 3 && tm.marcada === 'competencias' && JSON.stringify(tm.grupo) === '[["-","-","-","-"],["5.67","4.25","6.00","4"]]',
      'Tres medias: la sábana del grupo tiene las tres columnas y el acta sale de la que cuenta', JSON.stringify(tm));
    ok(tm.marcadaCrit === 'criterios' && JSON.stringify(tm.grupoCrit[1]) === '["5.67","4.25","6.00","6"]' && tm.fichaCrit.criterios === '5.67*',
      'Tres medias: con la materia «por criterios» se resalta esa media y el acta pasa a salir de ella', JSON.stringify(tm));
    await pagina.evaluate(async () => { appState = normalizarEstado(window.__tmGuardado); delete window.__tmGuardado; await saveState(true); const c = document.getElementById('informe-container'); ['data-selected-mat', 'data-selected-grp', 'data-selected-alu'].forEach(a => c.removeAttribute(a)); currentReportTab = 'alumno'; updateAllViews(); });

    // ===== Notas importadas de Moodle antes de vincular criterios (v2.50). Datos inventados; se restaura el estado al final =====
    await pagina.evaluate(() => {
      window.__miGuardado = JSON.parse(JSON.stringify(appState));
      appState.materias.push({ id: 'mi-m', nombre: 'Materia MI', curso: '4º' });
      appState.criterios.push({ id: 'miC1', codigo: 'MI.1', materiaId: 'mi-m', competencia: 'CE1', enunciado: 'C1' }, { id: 'miC2', codigo: 'MI.2', materiaId: 'mi-m', competencia: 'CE1', enunciado: 'C2' });
      appState.actividades.push({ id: 'MI1', materiaId: 'mi-m', titulo: 'Tarea Moodle', tipo: 'actividad', trimestre: '1', rubrica: [] });
      appState.alumnos.push(...[1, 2].map(n => ({ id: 'mi-a' + n, nombre: 'Alumno', apellidos: 'MI ' + n, email: `mi${n}@ejemplo.invalid`, grupo: 'MIG', materiaId: 'mi-m' })));
      const matriz = [['Nombre', 'Apellido(s)', 'Dirección de correo', 'Diseño', 'Contenido'], ['Alumno', 'MI 1', 'mi1@ejemplo.invalid', '3', '2'], ['Alumno', 'MI 2', 'mi2@ejemplo.invalid', '1', '0']];
      abrirModalMoodleMapper(appState.actividades.find(a => a.id === 'MI1'), analizarMatrizExcelMoodle(matriz));
      window.__mi = ejecutarImportacionMoodleDesdeMapper();
    });
    await pagina.waitForSelector('#modal-confirmacion-app:not(.hidden)', { timeout: 5000 });
    await pagina.click('#btn-confirm-app-aceptar');
    await pagina.waitForFunction(() => /Falta vincular criterios/.test(document.getElementById('confirm-app-titulo')?.textContent || '') && !document.getElementById('modal-confirmacion-app').classList.contains('hidden'), null, { timeout: 5000 });
    const miAviso = await pagina.textContent('#confirm-app-mensaje');
    await pagina.click('#btn-confirm-app-aceptar');
    const mi = await pagina.evaluate(async () => {
      await window.__mi; delete window.__mi;
      const o = { panel: !document.getElementById('panel-asignar-criterios-rubrica').classList.contains('hidden'),
        notas: appState.evaluaciones.filter(e => e.actividadId === 'MI1').map(e => e.notaFinal),
        antes: JSON.stringify(calcularNotasCriteriosAlumno('mi-a1', 'mi-m')) };
      closeModals();
      // Se vinculan después los criterios (lo que hace «Asignar Criterios a Rúbrica» al guardar la rúbrica).
      const act = appState.actividades.find(a => a.id === 'MI1');
      act.rubrica[0].criteriosOficialesIds = ['miC1']; act.rubrica[1].criteriosOficialesIds = ['miC2'];
      const n1 = calcularNotasCriteriosAlumno('mi-a1', 'mi-m'), n2 = calcularNotasCriteriosAlumno('mi-a2', 'mi-m');
      o.despues = [n1.miC1?.media, n1.miC2?.media, n2.miC1?.media, n2.miC2?.media];
      o.copiaIntacta = appState.evaluaciones.filter(e => e.actividadId === 'MI1').every(e => e.rubricaSnapshot.every(i => i.criteriosOficialesIds.length === 0));
      // Un ítem que ya no está en la rúbrica actual conserva los criterios de su copia.
      appState.actividades.push({ id: 'MI2', materiaId: 'mi-m', titulo: 'Rúbrica cambiada', tipo: 'actividad', trimestre: '1', rubrica: [{ id: 'nuevo', nombre: 'Nuevo', criteriosOficialesIds: ['miC2'], niveles: [{ puntos: 0, desc: 'a' }, { puntos: 10, desc: 'b' }] }] });
      appState.evaluaciones.push({ id: 'mi-e9', actividadId: 'MI2', alumnoId: 'mi-a3', materiaId: 'mi-m', puntuaciones: { viejo: 8 }, notaFinal: 8, estadoEvaluacion: 'completa',
        rubricaSnapshot: [{ id: 'viejo', nombre: 'Viejo', criteriosOficialesIds: ['miC1'], niveles: [{ puntos: 0, desc: 'a' }, { puntos: 10, desc: 'b' }] }] });
      const n3 = calcularNotasCriteriosAlumno('mi-a3', 'mi-m');
      o.itemQuitado = [n3.miC1?.media, n3.miC2?.media];
      // Examen: ejercicio sin criterio al corregir y vinculado después.
      appState.actividades.push({ id: 'MIX', materiaId: 'mi-m', titulo: 'Examen', tipo: 'examen', trimestre: '1', ejercicios: [{ id: 'x1', enunciado: 'Ejercicio', maxPuntos: 10, criteriosIds: ['miC2'] }] });
      appState.evaluaciones.push({ id: 'mi-ex', actividadId: 'MIX', alumnoId: 'mi-a3', materiaId: 'mi-m', puntuaciones: {}, puntuacionesEjercicios: { x1: 6 }, escalaPuntuacionEjercicios: 10, notaFinal: 6,
        estadoEvaluacion: 'completa', examenSnapshot: [{ id: 'x1', enunciado: 'Ejercicio', maxPuntos: 10, criteriosIds: [] }], modo: 'moodle-exam-import' });
      const n4 = calcularNotasCriteriosAlumno('mi-a3', 'mi-m');
      o.examen = [n4.miC1?.media, n4.miC2?.media];
      appState = normalizarEstado(window.__miGuardado); delete window.__miGuardado; await saveState(true); updateAllViews();
      return o;
    });
    ok(/Las notas se han guardado/.test(miAviso) && /ningún ítem/.test(miAviso) && mi.panel && JSON.stringify(mi.notas) === '[10,2]',
      'Moodle sin criterios: guarda las notas, avisa de que no cuentan y abre «Asignar Criterios a Rúbrica»', miAviso.slice(0, 160) + ' ' + JSON.stringify(mi));
    ok(mi.antes === '{}' && JSON.stringify(mi.despues) === '[10,10,3.33,0]' && mi.copiaIntacta,
      'Moodle sin criterios: al vincular después los criterios, las notas ya importadas cuentan (sin tocar la copia guardada)', JSON.stringify(mi));
    ok(JSON.stringify(mi.itemQuitado) === '[8,null]' && JSON.stringify(mi.examen) === '[8,6]',
      'Criterios actuales: un ítem quitado de la rúbrica conserva los de su copia, y en exámenes cuentan los criterios actuales del ejercicio', JSON.stringify(mi));

    // ===== Notas por debajo de 5 en rojo en los informes (v2.51). Datos inventados; se restaura el estado al final =====
    const rj = await pagina.evaluate(() => {
      window.__rjGuardado = JSON.parse(JSON.stringify(appState));
      appState.materias.push({ id: 'rj-m', nombre: 'Materia RJ', curso: '4º' });
      appState.criterios.push({ id: 'rjA', codigo: 'RJ.A', materiaId: 'rj-m', competencia: 'CE1', enunciado: 'A' });
      appState.actividades.push({ id: 'RJ1', materiaId: 'rj-m', titulo: 'Tarea RJ', tipo: 'actividad', trimestre: '1', rubrica: [{ id: 'rj-i', nombre: 'Ítem', criteriosOficialesIds: ['rjA'], niveles: [{ puntos: 0, desc: 'a' }, { puntos: 10, desc: 'b' }] }] });
      appState.alumnos.push({ id: 'rj-a1', nombre: 'Bajo', apellidos: 'RJ', grupo: 'RJG', materiaId: 'rj-m' }, { id: 'rj-a2', nombre: 'Alto', apellidos: 'RJ', grupo: 'RJG', materiaId: 'rj-m' });
      appState.evaluaciones.push({ id: 'rj-e1', actividadId: 'RJ1', alumnoId: 'rj-a1', materiaId: 'rj-m', puntuaciones: { 'rj-i': 3 }, notaFinal: 3, estadoEvaluacion: 'completa' },
        { id: 'rj-e2', actividadId: 'RJ1', alumnoId: 'rj-a2', materiaId: 'rj-m', puntuaciones: { 'rj-i': 8 }, notaFinal: 8, estadoEvaluacion: 'completa' });
      const cont = document.getElementById('informe-container');
      cont.setAttribute('data-selected-mat', 'rj-m'); cont.setAttribute('data-selected-grp', '');
      const trim = document.getElementById('filtro-informe-trimestre'); if (trim) trim.value = '';
      const ficha = alu => { cont.setAttribute('data-selected-alu', alu); switchReportTab('alumno');
        return { media: cont.querySelector('[data-media-lomloe]').className.includes('bg-rose-600'), acta: cont.querySelector('[data-nota-acta]').className.includes('bg-rose-600') }; };
      const o = { bajo: ficha('rj-a1'), alto: ficha('rj-a2') };
      switchReportTab('grupo');
      o.filas = [...cont.querySelectorAll('tbody tr')].map(tr => [...tr.querySelectorAll('td[data-media], td[data-acta]')].map(td => td.className.includes('text-rose-600')));
      return o;
    });
    ok(rj.bajo.media && rj.bajo.acta && !rj.alto.media && !rj.alto.acta,
      'Rojo: en la ficha, la Media LOMLOE y la nota de acta salen en rojo solo si son menores que 5', JSON.stringify(rj));
    ok(JSON.stringify(rj.filas) === '[[false,false,false,false],[true,true,true,true]]',
      'Rojo: en la sábana del grupo, las medias y el acta menores que 5 salen en rojo', JSON.stringify(rj.filas));
    const rjc = await pagina.evaluate(async () => {
      await irACorregirActividad('RJ1');
      const leer = alu => { document.getElementById('ocr-select-alumno').value = alu; cargarRubricaCorrector();
        return { estado: !!document.querySelector('#corrector-alumno-estado .text-rose-600'), total: !!document.querySelector('#ocr-calculated-total [data-nota-total].text-rose-600') }; };
      return { bajo: leer('rj-a1'), alto: leer('rj-a2') };
    });
    ok(rjc.bajo.estado && rjc.bajo.total && !rjc.alto.estado && !rjc.alto.total,
      'Rojo: en el corrector, la nota del alumno y el total salen en rojo si son menores que 5', JSON.stringify(rjc));
    await pagina.evaluate(async () => { appState = normalizarEstado(window.__rjGuardado); delete window.__rjGuardado; await saveState(true); const c = document.getElementById('informe-container'); ['data-selected-mat', 'data-selected-grp', 'data-selected-alu'].forEach(a => c.removeAttribute(a)); currentReportTab = 'alumno'; updateAllViews(); });
    // ===== Peso de un criterio en cada actividad (v2.52). Datos inventados; se restaura el estado al final =====
    const pw = await pagina.evaluate(async () => {
      window.__pwGuardado = JSON.parse(JSON.stringify(appState));
      appState.materias.push({ id: 'pw-m', nombre: 'Materia PW', curso: '4º' });
      appState.criterios.push({ id: 'pwC', codigo: 'PW.1', materiaId: 'pw-m', competencia: 'CE1', enunciado: 'Criterio PW' }, { id: 'pwD', codigo: 'PW.2', materiaId: 'pw-m', competencia: 'CE1', enunciado: 'Otro' });
      const rub = cids => [{ id: 'pw-i', nombre: 'Ítem', criteriosOficialesIds: cids, niveles: [{ puntos: 0, desc: 'a' }, { puntos: 10, desc: 'b' }] }];
      appState.actividades.push({ id: 'PW1', materiaId: 'pw-m', titulo: 'Primera', tipo: 'actividad', trimestre: '1', rubrica: rub(['pwC', 'pwD']) },
        { id: 'PW2', materiaId: 'pw-m', titulo: 'Segunda', tipo: 'actividad', trimestre: '1', rubrica: rub(['pwC', 'pwD']) },
        { id: 'PW3', materiaId: 'pw-m', titulo: 'Recuperación', tipo: 'actividad', trimestre: '1', esRecuperacion: true, rubrica: rub(['pwC']) });
      appState.alumnos.push({ id: 'pw-a', nombre: 'Uno', apellidos: 'PW', grupo: 'PWG', materiaId: 'pw-m' });
      const ev = (id, act, n) => ({ id, actividadId: act, alumnoId: 'pw-a', materiaId: 'pw-m', puntuaciones: { 'pw-i': n }, notaFinal: n, estadoEvaluacion: 'completa' });
      appState.evaluaciones.push(ev('pw-e1', 'PW1', 10), ev('pw-e2', 'PW2', 4));
      const n = () => { const r = calcularNotasCriteriosAlumno('pw-a', 'pw-m'); return [r.pwC?.media, r.pwD?.media]; };
      const o = { auto: n() };
      appState.actividades.find(a => a.id === 'PW2').pesoCriterioActividad = { pwC: 3 };
      o.peso3 = n();                       // PW1 sin peso indicado: cuenta 1 -> (10 + 4*3) / 4 = 5,5; PW.2 sigue automático
      appState.actividades.find(a => a.id === 'PW2').pesoCriterioActividad = { pwC: 0 };
      o.peso0 = n();
      appState.actividades.find(a => a.id === 'PW2').pesoCriterioActividad = { pwC: 3 };
      appState.evaluaciones.push(ev('pw-e3', 'PW3', 9));
      o.recuperacion = n();                // la recuperación (9) supera la media ponderada (5,5) y la sustituye
      appState.evaluaciones = appState.evaluaciones.filter(e => e.id !== 'pw-e3');
      delete appState.actividades.find(a => a.id === 'PW2').pesoCriterioActividad;
      await saveState(true);
      // Ventana «Pesos por actividad» desde Materias y Criterios
      switchTab('asignaturas'); populateSelectOptions();
      const filtro = document.getElementById('filtro-materia-criterios'); filtro.value = 'pw-m'; renderCriterios();
      document.querySelector('#tabla-criterios-body [data-action="pesos-criterio"][data-id="pwC"]').click();
      o.abierta = !document.getElementById('modal-pesos-criterio').classList.contains('hidden');
      o.filas = [...document.querySelectorAll('#tabla-pesos-criterio tr')].map(tr => tr.querySelector('td').textContent.trim());
      o.inputsDesactivados = [...document.querySelectorAll('#tabla-pesos-criterio input')].every(i => i.disabled);
      document.getElementById('btn-pesos-criterio-modo').click();
      const inp = document.querySelector('#tabla-pesos-criterio input[data-act-peso="PW2"]');
      inp.value = '3'; inp.dispatchEvent(new Event('change', { bubbles: true }));
      o.pct = [...document.querySelectorAll('#tabla-pesos-criterio [data-pct]')].map(td => td.textContent.trim());
      await guardarPesosCriterio();
      o.guardado = appState.actividades.filter(a => a.id.startsWith('PW')).map(a => a.pesoCriterioActividad || null);
      o.persistido = (ultimoEstadoPersistido?.actividades || []).find(a => a.id === 'PW2')?.pesoCriterioActividad?.pwC;
      o.media = n();
      o.botonAzul = document.querySelector('#tabla-criterios-body [data-action="pesos-criterio"][data-id="pwC"]').className.includes('bg-indigo-600');
      o.punto = obtenerPuntosRestauracion()[0]?.motivo;
      // Copia de seguridad: exportar (cifrada) y volver a importar conserva los pesos
      window.__pwCopia = await generarTextoBackupCifrado();
      appState.actividades.forEach(a => { delete a.pesoCriterioActividad; });
      await saveState(true);
      o.sinPesos = n();
      return o;
    });
    await pagina.setInputFiles('#file-backup-import', { name: 'copia.json', mimeType: 'application/json', buffer: Buffer.from(await pagina.evaluate(() => window.__pwCopia), 'utf8') });
    await pagina.waitForSelector('#modal-confirmacion-app:not(.hidden)', { timeout: 10000 });
    await pagina.click('#btn-confirm-app-aceptar');
    await pagina.waitForFunction(() => (appState.actividades || []).some(a => a.id === 'PW2' && a.pesoCriterioActividad), null, { timeout: 15000 });
    const pw2 = await pagina.evaluate(async () => {
      const r = calcularNotasCriteriosAlumno('pw-a', 'pw-m');
      const o = { tras: [r.pwC?.media, r.pwD?.media], pesos: appState.actividades.filter(a => a.id.startsWith('PW')).map(a => a.pesoCriterioActividad || null) };
      // Volver al cálculo automático quita los pesos de ese criterio
      abrirPesosCriterio('pwC'); document.getElementById('btn-pesos-criterio-modo').click(); await guardarPesosCriterio();
      o.automatico = appState.actividades.filter(a => a.id.startsWith('PW')).map(a => a.pesoCriterioActividad || null);
      const r2 = calcularNotasCriteriosAlumno('pw-a', 'pw-m'); o.trasAuto = [r2.pwC?.media, r2.pwD?.media];
      delete window.__pwCopia;
      appState = normalizarEstado(window.__pwGuardado); delete window.__pwGuardado; await saveState(true); closeModals(); updateAllViews(); switchTab('dashboard');
      return o;
    });
    ok(JSON.stringify(pw.auto) === '[7,7]' && JSON.stringify(pw.peso3) === '[5.5,7]' && JSON.stringify(pw.peso0) === '[10,7]' && JSON.stringify(pw.recuperacion) === '[9,7]',
      'Pesos por actividad: media ponderada del criterio (peso 3 -> 5,5; peso 0 no cuenta); los demás criterios y las recuperaciones no cambian', JSON.stringify(pw));
    ok(pw.abierta && JSON.stringify(pw.filas) === '["Primera","Segunda"]' && pw.inputsDesactivados && JSON.stringify(pw.pct) === '["25 %","75 %"]',
      'Pesos por actividad: la ventana lista las actividades que evalúan el criterio (no la recuperación) y muestra el reparto', JSON.stringify(pw));
    ok(JSON.stringify(pw.guardado) === '[{"pwC":1},{"pwC":3},null]' && pw.persistido === 3 && JSON.stringify(pw.media) === '[5.5,7]' && pw.botonAzul && /pesos por actividad/.test(pw.punto || ''),
      'Pesos por actividad: guarda los pesos con punto de restauración y el criterio queda marcado', JSON.stringify(pw));
    ok(JSON.stringify(pw.sinPesos) === '[7,7]' && JSON.stringify(pw2.tras) === '[5.5,7]' && JSON.stringify(pw2.pesos) === '[{"pwC":1},{"pwC":3},null]',
      'Pesos por actividad: exportar e importar una copia de seguridad conserva los pesos', JSON.stringify(pw2));
    ok(JSON.stringify(pw2.automatico) === '[null,null,null]' && JSON.stringify(pw2.trasAuto) === '[7,7]',
      'Pesos por actividad: «Volver al cálculo automático» quita los pesos y la media vuelve a ser la de antes', JSON.stringify(pw2));

    // ===== Comentario para el boletín del alumnado suspenso (v2.54). Datos inventados; se restaura el estado al final =====
    const cs = await pagina.evaluate(() => {
      window.__csGuardado = JSON.parse(JSON.stringify(appState));
      const copiarOriginal = copiarTextoAlPortapapeles; let copiado = null;
      copiarTextoAlPortapapeles = t => { copiado = t; };
      appState.materias.push({ id: 'cs-m', nombre: 'Materia CS', curso: '4º' });
      appState.criterios.push({ id: 'cs1', codigo: 'CS.1', materiaId: 'cs-m', competencia: 'CE1', enunciado: 'Crear contenidos digitales sencillos aplicando licencias de uso y respetando la autoría de otras personas.' },
        { id: 'cs2', codigo: 'CS.2', materiaId: 'cs-m', competencia: 'CE1', enunciado: 'Organizar archivos.' },
        { id: 'cs3', codigo: 'CS.3', materiaId: 'cs-m', competencia: 'CE1', enunciado: 'Otro criterio' });
      const rub = cid => [{ id: 'cs-i', nombre: 'Ítem', criteriosOficialesIds: [cid], niveles: [{ puntos: 0, desc: 'a' }, { puntos: 10, desc: 'b' }] }];
      const act = (id, cid) => ({ id, materiaId: 'cs-m', titulo: 'Tarea ' + id, tipo: 'actividad', trimestre: '1', rubrica: rub(cid) });
      appState.actividades.push(act('CS1', 'cs1'), act('CS2', 'cs2'), act('CS3', 'cs3'), act('CS4', 'cs1'));
      appState.alumnos.push({ id: 'cs-a1', nombre: 'Zeta', apellidos: 'Prueba', grupo: 'CSG', materiaId: 'cs-m' }, { id: 'cs-a2', nombre: 'Dos', apellidos: 'Prueba', grupo: 'CSG', materiaId: 'cs-m' });
      const ev = (id, a, alu, n, estado = 'completa') => ({ id, actividadId: a, alumnoId: alu, materiaId: 'cs-m', puntuaciones: { 'cs-i': n }, notaFinal: n, estadoEvaluacion: estado });
      // cs-a1: CS.1 = 2, CS.2 = 0 (no entregada), CS.3 = 9 -> media 3,67 -> acta 4; Tarea CS4 sin nota. cs-a2: todo 8.
      appState.evaluaciones.push(ev('cs-e1', 'CS1', 'cs-a1', 2), ev('cs-e2', 'CS2', 'cs-a1', 0, 'no_entregada'), ev('cs-e3', 'CS3', 'cs-a1', 9),
        ...['CS1', 'CS2', 'CS3', 'CS4'].map((a, i) => ev('cs-f' + i, a, 'cs-a2', 8)));
      const al = id => appState.alumnos.find(a => a.id === id);
      const r1 = generarComentarioSuspenso(al('cs-a1'), 'cs-m', ''), r2 = generarComentarioSuspenso(al('cs-a2'), 'cs-m', '');
      const o = { suspenso: r1.suspenso, acta: r1.acta, texto: r1.texto, sinNota: r1.sinNota, aprobado: !r2.suspenso && r2.texto === '' };
      // Ficha del alumno
      const cont = document.getElementById('informe-container');
      cont.setAttribute('data-selected-mat', 'cs-m'); cont.setAttribute('data-selected-grp', ''); cont.setAttribute('data-selected-alu', 'cs-a1');
      const trim = document.getElementById('filtro-informe-trimestre'); if (trim) trim.value = '';
      switchReportTab('alumno');
      const ta = document.getElementById('comentario-suspenso-texto');
      o.fichaTexto = ta?.value; o.fichaAvisoSinNota = /1 actividad está sin nota/.test(document.getElementById('comentario-suspenso-ficha')?.textContent || '');
      ta.value = 'Texto retocado por el docente.';
      document.querySelector('#comentario-suspenso-ficha button').click(); o.copiaFicha = copiado;
      copiarBoletinIndividualAlumno('cs-a1', 'cs-m', ''); o.boletin = copiado;
      cont.setAttribute('data-selected-alu', 'cs-a2'); renderInformeView();
      o.fichaAprobado = !document.getElementById('comentario-suspenso-ficha');
      copiarBoletinIndividualAlumno('cs-a2', 'cs-m', ''); o.boletinAprobado = copiado;
      // Vista de grupo
      switchReportTab('grupo');
      document.getElementById('btn-comentarios-suspensos').click();
      o.modal = !document.getElementById('modal-comentarios-suspensos').classList.contains('hidden');
      o.items = [...document.querySelectorAll('#lista-comentarios-suspensos [data-comentario-suspenso]')].map(d => [d.dataset.comentarioSuspenso, d.querySelector('textarea').value]);
      document.querySelector('#lista-comentarios-suspensos [data-comentario-suspenso="cs-a1"] button').click(); o.copiaUno = copiado;
      copiarTodosComentariosSuspensos(); o.copiaTodos = copiado;
      copiarTextoAlPortapapeles = copiarOriginal;
      return o;
    });
    await pagina.evaluate(async () => { appState = normalizarEstado(window.__csGuardado); delete window.__csGuardado; await saveState(true); closeModals(); const c = document.getElementById('informe-container'); ['data-selected-mat', 'data-selected-grp', 'data-selected-alu'].forEach(a => c.removeAttribute(a)); currentReportTab = 'alumno'; updateAllViews(); switchTab('dashboard'); });
    const textoCs = 'Calificación: 4 (insuficiente). No ha superado 2 criterios: CS.2 (0,00: organizar archivos), CS.1 (2,00: crear contenidos digitales sencillos aplicando licencias de uso y…). No ha entregado una actividad (Tarea CS2) y no llega al 5 en una actividad (Tarea CS1 (2,00)). Deberá reforzar esos criterios y entregar las actividades pendientes para superar la materia.';
    ok(cs.suspenso && cs.acta === 4 && cs.texto === textoCs && JSON.stringify(cs.sinNota) === '["Tarea CS4"]' && !/Zeta|Prueba/.test(cs.texto) && cs.aprobado,
      'Comentario de suspenso: explica criterios no superados, no entregadas y suspensas, sin el nombre; nada para quien aprueba', JSON.stringify(cs));
    ok(cs.fichaTexto === textoCs && cs.fichaAvisoSinNota && cs.copiaFicha === 'Texto retocado por el docente.' && /\nComentario:\nTexto retocado por el docente\.$/.test(cs.boletin || '') && cs.fichaAprobado && !/Comentario:/.test(cs.boletinAprobado || ''),
      'Comentario de suspenso: la ficha lo muestra editable y «Copiar boletín» incluye el texto retocado', JSON.stringify(cs));
    ok(cs.modal && JSON.stringify(cs.items) === JSON.stringify([['cs-a1', textoCs]]) && cs.copiaUno === textoCs && cs.copiaTodos === 'Prueba, Zeta\n' + textoCs,
      'Comentario de suspenso: la vista de grupo lista solo a los suspensos con su comentario y permite copiarlos', JSON.stringify(cs));

    // ===== Criterios de Séneca por grupo (v2.56): Bachillerato con modalidades (CyT y HCS). Datos inventados; se restaura el estado =====
    const GA = '40000001', GH = '40000002';   // grupo de Séneca de CyT y de HCS
    const leerBt = (grupo, ids) => ({ formato: 'edueval-seneca-criterios', version: 1, entorno: 'produccion', cursoAcademico: '2026-2027', grupo: { id: grupo, texto: '1º Bach / TICO / ' + grupo }, materia: 'TICO',
      configuracion: { sistemaCriterial: true, categorias: ['EDUEVAL'] }, competencias: [], criterios: [{ id: ids[0], codigo: 'TICO.1.1', texto: 'Reconocer el proceso.' }, { id: ids[1], codigo: 'TICO.1.2', texto: 'Otro.' }] });
    const bt = await pagina.evaluate(({ GA, GH, hcs }) => {
      window.__btGuardado = JSON.parse(JSON.stringify(appState));
      closeModals();
      appState.materias.push({ id: 'bt-m', nombre: 'TIC I', curso: '1º Bach' });
      const viejo = id => ({ criterioId: id, codigo: '', entorno: 'produccion', curso: '2026-2027', vinculado: '2026-12-01' });   // vínculo anterior a v2.56 (sin grupos)
      appState.criterios.push({ id: 'bt1', codigo: 'TICO.1.1', materiaId: 'bt-m', competencia: 'CE1', enunciado: 'Uno', peso: null, estado: 'activo', seneca: { ...viejo('501'), codigo: 'TICO.1.1' } },
        { id: 'bt2', codigo: 'TICO.1.2', materiaId: 'bt-m', competencia: 'CE1', enunciado: 'Dos', peso: null, estado: 'activo', seneca: { ...viejo('502'), codigo: 'TICO.1.2' } });
      const deMat = () => appState.criterios.filter(c => c.materiaId === 'bt-m');
      const d = validarCriteriosSeneca(hcs).datos;
      const o = {};
      o.antes = emparejarCriteriosSeneca(d.criterios, deMat(), 'produccion').map(f => f.tipo);                 // sin grupo: como antes (no se podía)
      o.hcs = emparejarCriteriosSeneca(d.criterios, deMat(), 'produccion', GH).map(f => `${f.tipo}:${f.destino}:${/otro grupo/.test(f.aviso)}`);
      openModalCriteriosSeneca();
      document.getElementById('critsen-materia').value = 'bt-m';
      _cargarCriteriosSeneca(d, 'archivo');
      document.getElementById('critsen-materia').value = 'bt-m'; analizarCriteriosSeneca();
      o.contador = document.getElementById('critsen-contador').textContent;
      window.__btGuardar = guardarCriteriosSeneca();
      return o;
    }, { GA, GH, hcs: leerBt(GH, ['601', '602']) });
    await pagina.waitForSelector('#modal-confirmacion-app:not(.hidden)', { timeout: 5000 });
    await pagina.click('#btn-confirm-app-aceptar');
    const bt2 = await pagina.evaluate(async ({ GA, GH, hcs, cyt }) => {
      await window.__btGuardar; delete window.__btGuardar;
      const c = id => appState.criterios.find(x => x.id === id);
      const deMat = () => appState.criterios.filter(x => x.materiaId === 'bt-m');
      const o = { bt1: { seneca: c('bt1').seneca.criterioId, otros: (c('bt1').senecaOtros || []).map(v => `${v.criterioId}:${(v.grupos || []).join('+')}`) } };
      o.relecturaHcs = emparejarCriteriosSeneca(validarCriteriosSeneca(hcs).datos.criterios, deMat(), 'produccion', GH).map(f => f.tipo + (f.ampliar ? '+' : ''));
      o.relecturaCyt = emparejarCriteriosSeneca(validarCriteriosSeneca(cyt).datos.criterios, deMat(), 'produccion', GA).map(f => f.tipo + (f.ampliar ? '+' : ''));
      o.paraGrupo = [GA, GH, '40000009'].map(g => vinculoCriterioParaGrupo(c('bt1'), 'produccion', g)?.criterioId || null);
      // Vínculos nuevos (con grupos) en dos modalidades: otro grupo no sabe cuál usar hasta leerlo allí
      const nuevo = { id: 'bt9', codigo: 'TICO.9.9', seneca: { criterioId: '701', entorno: 'produccion', grupos: [GA] }, senecaOtros: [{ criterioId: '801', entorno: 'produccion', grupos: [GH] }] };
      o.ambiguo = vinculoCriterioParaGrupo(nuevo, 'produccion', '40000003');
      o.ampliar = emparejarCriteriosSeneca([{ id: '701', codigo: 'TICO.9.9', texto: '' }], [nuevo], 'produccion', '40000003').map(f => f.tipo + (f.ampliar ? '+' : ''));
      // Enviar notas: cada grupo de Séneca recibe el identificador de su modalidad
      const sen = (id, g) => ({ alumnoId: id, matricula: '2' + id, grupoId: g, unidad: '1º Bach B', curso: '2026-2027', entorno: 'produccion', vinculado: '2026-12-01' });
      appState.alumnos.push({ id: 'bt-a1', nombre: 'Uno', apellidos: 'BT', grupo: '1B', materiaId: 'bt-m', seneca: sen('3000001', GA) }, { id: 'bt-a2', nombre: 'Dos', apellidos: 'BT', grupo: '1B', materiaId: 'bt-m', seneca: sen('3000002', GH) });
      const act = { id: 'bt-r1', titulo: 'Práctica', tipo: 'rubrica', materiaId: 'bt-m', trimestre: '1', rubrica: [{ id: 'i1', nombre: 'X', niveles: [{ puntos: 0 }, { puntos: 10 }], criteriosOficialesIds: ['bt1'] }] };
      appState.actividades.push(act);
      appState.evaluaciones.push({ id: 'bt-v1', actividadId: 'bt-r1', alumnoId: 'bt-a1', puntuaciones: { i1: 8 }, notaFinal: 8 }, { id: 'bt-v2', actividadId: 'bt-r1', alumnoId: 'bt-a2', puntuaciones: { i1: 6 }, notaFinal: 6 });
      const grupos = gruposSenecaMateria('bt-m');
      o.envio = Object.fromEntries(grupos.map(g => { const an = analizarActividadNotasSeneca(act, g, true); return [g.grupoId, { criterios: [...an.criterios.keys()], notas: an.notas, sinVinculo: [...an.sinVinculo] }]; }));
      // Copia de seguridad: conserva los vínculos de las dos modalidades
      const copia = JSON.parse(JSON.stringify(appState));
      o.copiaValida = validarDatosBackup(copia).valido;
      o.copiaConserva = (normalizarEstado(copia).criterios.find(x => x.id === 'bt1').senecaOtros || []).map(v => v.criterioId);
      appState = normalizarEstado(window.__btGuardado); delete window.__btGuardado; await saveState(true); closeModals(); updateAllViews();
      return o;
    }, { GA, GH, hcs: leerBt(GH, ['601', '602']), cyt: leerBt(GA, ['501', '502']) });
    ok(JSON.stringify(bt.antes) === '["nuevo","nuevo"]' && JSON.stringify(bt.hcs) === '["codigo:bt1:true","codigo:bt2:true"]' && /Se vincularán: 2/.test(bt.contador),
      'Criterios Séneca por grupo: el criterio ya vinculado en CyT queda libre para HCS y se avisa', JSON.stringify(bt));
    ok(bt2.bt1.seneca === '501' && JSON.stringify(bt2.bt1.otros) === `["601:${GH}"]` && JSON.stringify(bt2.relecturaHcs) === '["vinculado","vinculado"]' && JSON.stringify(bt2.relecturaCyt) === '["vinculado","vinculado"]',
      'Criterios Séneca por grupo: guarda el segundo vínculo sin tocar el primero y las dos lecturas lo reconocen', JSON.stringify(bt2));
    ok(JSON.stringify(bt2.paraGrupo) === '["501","601","501"]' && bt2.ambiguo === null && JSON.stringify(bt2.ampliar) === '["vinculado+"]',
      'Criterios Séneca por grupo: al enviar se usa el vínculo del grupo; si hay dudas se pide leerlo en ese grupo', JSON.stringify(bt2));
    ok(JSON.stringify(bt2.envio[GA]) === '{"criterios":["501"],"notas":[{"alumnoId":"3000001","criterios":{"501":8}}],"sinVinculo":[]}'
      && JSON.stringify(bt2.envio[GH]) === '{"criterios":["601"],"notas":[{"alumnoId":"3000002","criterios":{"601":6}}],"sinVinculo":[]}',
      'Criterios Séneca por grupo: cada grupo de Séneca recibe las notas con el criterio de su modalidad', JSON.stringify(bt2.envio));
    ok(bt2.copiaValida && JSON.stringify(bt2.copiaConserva) === '["601"]', 'Criterios Séneca por grupo: la copia de seguridad conserva los vínculos', JSON.stringify(bt2));

    // ===== Grupo mixto de Bachillerato (v2.58): un grupo de Séneca con dos modalidades; cada criterio sale dos veces. Datos inventados =====
    const GM = '50000001';
    const crs = (id, codigo, modalidad) => ({ id, codigo, texto: 'Texto ' + codigo, competencia: codigo.split('.').slice(0, 3).join('.'), modalidad });
    const leerMx = { formato: 'edueval-seneca-criterios', version: 1, entorno: 'produccion', cursoAcademico: '2026-2027', grupo: { id: GM, texto: '1º Bach (HCS) 1º Bach (CyT) / TICO / 1º BACH A B' }, materia: 'TICO',
      configuracion: { sistemaCriterial: true, categorias: ['UD 01'] }, competencias: [],
      criterios: [crs('23950', 'TICO.1.1.1', '1º Bto HCS'), crs('23382', 'TICO.1.1.1', '1ºBto CyT'), crs('23951', 'TICO.1.1.2', '1º Bto HCS'), crs('23383', 'TICO.1.1.2', '1ºBto CyT'),
        crs('23999', 'TICO.1.9.9', '1º Bto HCS'), crs('23398', 'TICO.1.9.9', '1ºBto CyT')] };
    const mx = await pagina.evaluate(({ GM, leerMx }) => {
      window.__mxGuardado = JSON.parse(JSON.stringify(appState));
      closeModals();
      const o = {};
      o.claves = [claveCodigoCriterioSeneca('TICO1_1.1') === claveCodigoCriterioSeneca('TICO.1.1.1'), claveCodigoCriterioSeneca('TICO.11.1') !== claveCodigoCriterioSeneca('TICO.1.11'), claveCodigoCriterioSeneca('dig.4.1.2 ') === claveCodigoCriterioSeneca('DIG.4.1.2')];
      const v = validarCriteriosSeneca(leerMx);
      o.valido = v.errores.length === 0 && v.datos.criterios.filter(c => c.modalidad).length === 6;
      o.repetidaMisma = validarCriteriosSeneca({ ...leerMx, criterios: [leerMx.criterios[0], { ...leerMx.criterios[0], id: '1' }] }).errores.join();
      appState.materias.push({ id: 'mx-m', nombre: 'TIC I mixto', curso: '1º Bach' });
      // Como en un centro real: el 1.1.1 ya vinculado (antes de v2.58) con el de CyT; el 1.1.2 sin vincular. Códigos de EduEval «TICO1_1.x».
      appState.criterios.push({ id: 'mx1', codigo: 'TICO1_1.1', materiaId: 'mx-m', competencia: 'CE1', enunciado: 'Uno', peso: null, estado: 'activo', seneca: { criterioId: '23382', codigo: 'TICO.1.1.1', entorno: 'produccion', curso: '2026-2027', vinculado: '2026-12-01' } },
        { id: 'mx2', codigo: 'TICO1_1.2', materiaId: 'mx-m', competencia: 'CE1', enunciado: 'Dos', peso: null, estado: 'activo' });
      const deMat = () => appState.criterios.filter(c => c.materiaId === 'mx-m');
      o.filas = emparejarCriteriosSeneca(v.datos.criterios, deMat(), 'produccion', GM).map(f => `${f.s.id}:${f.tipo}${f.ampliar ? '+' : ''}:${f.destino}`);
      openModalCriteriosSeneca();
      document.getElementById('critsen-materia').value = 'mx-m';
      _cargarCriteriosSeneca(v.datos, 'archivo');
      document.getElementById('critsen-materia').value = 'mx-m'; analizarCriteriosSeneca();
      confirmarCriteriosSeneca('nuevo');   // el TICO.1.9.9 de las dos modalidades: se crea un solo criterio
      o.etiquetas = document.querySelectorAll('#critsen-tabla [data-modalidad]').length;
      o.contador = document.getElementById('critsen-contador').textContent;
      o.error = comprobarCriteriosSeneca(estadoCriteriosSeneca.filas, deMat(), 'produccion', contextoLecturaSeneca(v.datos.criterios, GM));
      window.__mxGuardar = guardarCriteriosSeneca();
      return o;
    }, { GM, leerMx });
    await pagina.waitForSelector('#modal-confirmacion-app:not(.hidden)', { timeout: 5000 });
    await pagina.click('#btn-confirm-app-aceptar');
    const mx2 = await pagina.evaluate(async ({ GM, leerMx }) => {
      await window.__mxGuardar; delete window.__mxGuardar;
      const deMat = () => appState.criterios.filter(c => c.materiaId === 'mx-m');
      const vinc = c => vinculosSenecaCriterio(c).map(v => `${v.criterioId}:${(v.grupos || []).join('+')}:${v.modalidad || ''}`);
      const o = { criterios: deMat().map(c => ({ codigo: c.codigo, v: vinc(c) })) };
      o.relectura = emparejarCriteriosSeneca(validarCriteriosSeneca(leerMx).datos.criterios, deMat(), 'produccion', GM).map(f => f.tipo + (f.ampliar ? '+' : ''));
      const c1 = deMat().find(c => c.id === 'mx1');
      o.paraGrupo = vinculosCriterioParaGrupo(c1, 'produccion', GM).map(v => v.criterioId);
      // Enviar: los dos identificadores de cada criterio, como equivalentes; el contador cuenta una nota por criterio
      const sen = id => ({ alumnoId: id, matricula: '2' + id, grupoId: GM, unidad: '1º BACH A', curso: '2026-2027', entorno: 'produccion', vinculado: '2026-12-01' });
      appState.alumnos.push({ id: 'mx-a1', nombre: 'Uno', apellidos: 'MX', grupo: '1A', materiaId: 'mx-m', seneca: sen('6000001') });
      const act = { id: 'mx-r1', titulo: 'Práctica', tipo: 'rubrica', materiaId: 'mx-m', trimestre: '1', rubrica: [{ id: 'i1', nombre: 'X', niveles: [{ puntos: 0 }, { puntos: 10 }], criteriosOficialesIds: ['mx1', 'mx2'] }] };
      appState.actividades.push(act);
      appState.evaluaciones.push({ id: 'mx-v1', actividadId: 'mx-r1', alumnoId: 'mx-a1', puntuaciones: { i1: 7 }, notaFinal: 7 });
      const an = analizarActividadNotasSeneca(act, gruposSenecaMateria('mx-m')[0], true, true);
      o.envio = { criterios: [...an.criterios.keys()].sort(), notas: an.notas, equivalentes: an.equivalentes, cuenta: contarNotasSeneca(an), sinVinculo: [...an.sinVinculo] };
      const copia = JSON.parse(JSON.stringify(appState));
      o.copia = validarDatosBackup(copia).valido && vinc(normalizarEstado(copia).criterios.find(c => c.id === 'mx1')).join() === vinc(c1).join();
      appState = normalizarEstado(window.__mxGuardado); delete window.__mxGuardado; await saveState(true); closeModals(); updateAllViews();
      return o;
    }, { GM, leerMx });
    ok(mx.claves.every(Boolean) && mx.valido && /repetido/.test(mx.repetidaMisma),
      'Grupo mixto: «TICO1_1.1» y «TICO.1.1.1» son el mismo código; se admite el mismo código una vez por modalidad', JSON.stringify(mx));
    ok(JSON.stringify(mx.filas) === JSON.stringify(['23950:codigo:mx1', '23382:vinculado+:mx1', '23951:codigo:mx2', '23383:codigo:mx2', '23999:nuevo:__nuevo', '23398:nuevo:__nuevo'])
      && mx.etiquetas === 6 && mx.error === '' && /Se vincularán: 3/.test(mx.contador),
      'Grupo mixto: cada criterio de EduEval se empareja con el de las dos modalidades', JSON.stringify(mx));
    ok(JSON.stringify(mx2.criterios) === JSON.stringify([
        { codigo: 'TICO1_1.1', v: [`23382:${GM}:1ºBto CyT`, `23950:${GM}:1º Bto HCS`] },
        { codigo: 'TICO1_1.2', v: [`23951:${GM}:1º Bto HCS`, `23383:${GM}:1ºBto CyT`] },
        { codigo: 'TICO.1.9.9', v: [`23999:${GM}:1º Bto HCS`, `23398:${GM}:1ºBto CyT`] }])
      && JSON.stringify(mx2.relectura) === JSON.stringify(['vinculado', 'vinculado', 'vinculado', 'vinculado', 'vinculado', 'vinculado']),
      'Grupo mixto: guarda un vínculo por modalidad (con grupo y modalidad), crea un solo criterio nuevo y la relectura los reconoce', JSON.stringify(mx2.criterios));
    ok(JSON.stringify(mx2.paraGrupo) === '["23382","23950"]' && JSON.stringify(mx2.envio.criterios) === '["23382","23383","23950","23951"]'
      && JSON.stringify(mx2.envio.notas) === '[{"alumnoId":"6000001","criterios":{"23382":7,"23383":7,"23950":7,"23951":7}}]'
      && JSON.stringify(mx2.envio.equivalentes) === '[["23382","23950"],["23951","23383"]]' && mx2.envio.cuenta === 2 && !mx2.envio.sinVinculo.length && mx2.copia,
      'Grupo mixto: al enviar van los criterios de las dos modalidades como equivalentes y se cuenta una nota por criterio', JSON.stringify(mx2));

    // v2.34: los títulos de las ventanas no deben confundirse con las ventanas (id que empieza por "modal-")
    const vt = await pagina.evaluate(async () => {
      const o = {};
      o.noCapas = [...document.querySelectorAll('[id^="modal-"]')].filter(m => !m.classList.contains('fixed')).map(m => m.id);
      o.dialogosSinCapa = [...document.querySelectorAll('[role="dialog"][id^="modal-"]')].filter(m => !m.classList.contains('fixed')).length;
      const visible = id => { const el = document.getElementById(id); return !!el && !el.classList.contains('hidden') && el.offsetParent !== null; };
      o.titulos = [];
      for (const [abrir, id] of [[openModalMateria, 'titulo-modal-materia'], [openModalCriterio, 'titulo-modal-criterio'], [openModalAlumno, 'titulo-modal-alumno'], [openModalActividad, 'titulo-modal-actividad'], [openModalExamen, 'titulo-modal-examen']]) {
        closeModals(); abrir(); await new Promise(r => setTimeout(r, 60));
        o.titulos.push(visible(id) ? 'ok' : id);
      }
      closeModals(); openModalMateria(); await new Promise(r => setTimeout(r, 60));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      o.escapeCierra = document.getElementById('modal-materia').classList.contains('hidden');
      closeModals();
      o.ningunoAbierto = ![...document.querySelectorAll('[id^="modal-"]')].some(m => !m.classList.contains('hidden'));
      return o;
    }).catch(e => ({ error: String(e) }));
    ok(vt.noCapas && vt.noCapas.length === 0 && vt.dialogosSinCapa === 0, 'Ventanas: solo las capas de ventana tienen id "modal-…" y papel de diálogo', JSON.stringify(vt));
    ok(vt.titulos && vt.titulos.every(t => t === 'ok'), 'Ventanas: el título se ve al abrir materia, criterio, alumno, actividad y examen tras cerrar otra', JSON.stringify(vt.titulos));
    ok(vt.escapeCierra && vt.ningunoAbierto, 'Ventanas: Escape cierra la ventana abierta y, al cerrar, no queda nada «abierto» que bloquee los atajos', JSON.stringify(vt));
  } finally { await navegador.close(); servidor.close(); }
}

(async () => {
  comprobacionesEstaticas();
  await comprobacionesNavegador();
  console.log(fallos ? `\n${fallos} comprobación(es) fallida(s).` : '\nTodas las comprobaciones han pasado.');
  process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
