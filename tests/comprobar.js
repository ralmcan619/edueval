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
  } finally { await navegador.close(); servidor.close(); }
}

(async () => {
  comprobacionesEstaticas();
  await comprobacionesNavegador();
  console.log(fallos ? `\n${fallos} comprobación(es) fallida(s).` : '\nTodas las comprobaciones han pasado.');
  process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
