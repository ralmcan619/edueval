// Comprobaciones de la librería de Excel (SheetJS) de EduEval: lectura y escritura reales en el navegador.
// No modifica datos reales: usa un perfil de navegador temporal.
// Uso: node tests/comprobar-excel.js   (requiere Node 18+ y Playwright: npm i -g playwright && npx playwright install chromium)
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { chromium } = require('playwright');
const RAIZ = path.resolve(__dirname, '..');
const VERSION_ESPERADA = '0.20.3';
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

let fallos = 0;
const ok = (cond, nombre, detalle = '') => { console.log(`${cond ? 'OK   ' : 'FALLO'} ${nombre}${!cond && detalle ? ' -> ' + detalle : ''}`); if (!cond) fallos++; };

function comprobacionesEstaticas() {
  const html = fs.readFileSync(path.join(RAIZ, 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const hashes = scripts.map(s => crypto.createHash('sha256').update(s.replace(/\r\n?/g, '\n'), 'utf8').digest('base64'));
  const csp = (html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/) || [])[1] || '';
  const cabeceras = fs.readFileSync(path.join(RAIZ, '_headers'), 'utf8');
  hashes.forEach((h, i) => {
    ok(csp.includes(`'sha256-${h}'`), `CSP de index.html autoriza el script en línea ${i + 1}`);
    ok(cabeceras.includes(`'sha256-${h}'`), `CSP de _headers autoriza el script en línea ${i + 1}`);
  });
  const lib = scripts.find(s => s.slice(0, 80).includes('xlsx.js')) || '';
  ok(lib.includes(`.version="${VERSION_ESPERADA}"`), `La librería incrustada es SheetJS ${VERSION_ESPERADA}`);
  const creditos = fs.readFileSync(path.join(RAIZ, 'LICENCIAS-TERCEROS.txt'), 'utf8');
  ok(creditos.includes(`SheetJS Community Edition ${VERSION_ESPERADA}`) && html.includes(`SheetJS Community Edition ${VERSION_ESPERADA}`), 'Créditos y licencias indican la versión nueva');
}

async function comprobacionesNavegador() {
  const servidor = http.createServer((req, res) => {
    const ruta = path.join(RAIZ, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
    if (!ruta.startsWith(RAIZ) || !fs.existsSync(ruta) || fs.statSync(ruta).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TIPOS[path.extname(ruta)] || 'application/octet-stream' }); fs.createReadStream(ruta).pipe(res);
  }).listen(0);
  const navegador = await chromium.launch();
  try {
    const contexto = await navegador.newContext({ acceptDownloads: true });
    const pagina = await contexto.newPage();
    const errores = [];
    pagina.on('console', m => { if (m.type() === 'error') errores.push(m.text()); });
    pagina.on('pageerror', e => errores.push(e.message));
    await pagina.goto(`http://localhost:${servidor.address().port}/index.html`);
    await pagina.waitForSelector('#modal-cifrado-local:not(.hidden)', { timeout: 15000 });
    await pagina.fill('#cifrado-local-clave', 'prueba-123456'); await pagina.fill('#cifrado-local-confirmacion', 'prueba-123456');
    await pagina.click('#cifrado-local-submit');
    await pagina.waitForSelector('#modal-cifrado-local.hidden', { state: 'attached', timeout: 20000 });
    ok(errores.length === 0, 'La página carga sin errores en consola', errores.join(' | '));

    // Lectura en el worker aislado (el camino normal de todas las importaciones)
    const r = await pagina.evaluate(async () => {
      const o = { version: XLSX.version };
      let workers = 0; const W = window.Worker;
      window.Worker = function (...a) { workers++; return new W(...a); };
      try {
        const ws = XLSX.utils.aoa_to_sheet([['Nombre', 'Grupo', 'Nota'], ['Ana Núñez', '4ºA', 7.5], ['Íñigo Peña', '4ºB', '=1+1']]);
        const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Hoja');
        const bin = XLSX.write(wb, { type: 'binary', bookType: 'xlsx' });
        o.xlsx = await leerFilasExcelSeguro(bin, { header: 1, defval: '' });
        o.objetos = await leerFilasExcelSeguro(bin, { defval: '' });
        const csv = unescape(encodeURIComponent('\uFEFFNombre;Grupo\r\nJosé Gómez;1ºC\r\n'));
        o.csv = await leerFilasExcelSeguro(csv, { header: 1, defval: '' });
        // Libro con una hoja con fórmula guardada: se lee el valor, nunca la fórmula
        const wsF = XLSX.utils.aoa_to_sheet([['A'], [1]]); wsF['A3'] = { t: 'n', v: 2, f: 'A2*2' }; wsF['!ref'] = 'A1:A3';
        const wbF = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wbF, wsF, 'F');
        o.formula = await leerFilasExcelSeguro(XLSX.write(wbF, { type: 'binary', bookType: 'xlsx' }), { header: 1, defval: '' });
        // Un archivo que no es Excel no debe romper la página
        try { o.basura = await leerFilasExcelSeguro('PK\x03\x04' + 'x'.repeat(200), { header: 1 }); } catch (e) { o.basuraError = String(e.message || e); }
        o.contaminado = ({}).polluted !== undefined || Object.prototype.hasOwnProperty('polluted');
      } finally { window.Worker = W; }
      o.workers = workers;
      return o;
    });
    ok(r.version === VERSION_ESPERADA, `XLSX.version es ${VERSION_ESPERADA}`, r.version);
    ok(JSON.stringify(r.xlsx) === JSON.stringify([['Nombre', 'Grupo', 'Nota'], ['Ana Núñez', '4ºA', 7.5], ['Íñigo Peña', '4ºB', '=1+1']]), 'Lee .xlsx (acentos, números y texto que parece fórmula)', JSON.stringify(r.xlsx));
    ok(r.objetos?.[0]?.Nombre === 'Ana Núñez' && r.objetos?.[1]?.Grupo === '4ºB', 'Lee .xlsx como filas con cabecera', JSON.stringify(r.objetos));
    ok(r.csv?.[1]?.[0] === 'José Gómez', 'Lee CSV en UTF-8 con BOM (el «CSV UTF-8» de Excel)', JSON.stringify(r.csv));
    // CSV: UTF-8 sin BOM (Google Sheets, LibreOffice, Bloc de notas), UTF-8 con BOM (Excel «CSV UTF-8») y Windows-1252 (Excel «CSV» en español)
    const c = await pagina.evaluate(async () => {
      const utf8 = t => unescape(encodeURIComponent(t));
      const cp1252 = t => [...t].map(ch => ({ 'é': '\xE9', 'ó': '\xF3', 'º': '\xBA', 'ñ': '\xF1', 'Ñ': '\xD1', 'í': '\xED' })[ch] || ch).join('');
      const txt = 'Nombre;Población\r\nJosé Gómez;Peñíscola 1ºC\r\n';
      const leer = async d => (await leerFilasExcelSeguro(d, { header: 1, defval: '' }))[1];
      return { sinBom: await leer(utf8(txt)), conBom: await leer(utf8('\uFEFF' + txt)), ansi: await leer(cp1252(txt)), soloAscii: await leer('a;b\r\nc;d\r\n'),
        objetos: (await leerFilasExcelSeguro(utf8(txt), { defval: '' }))[0] };
    });
    const esperado = '["José Gómez","Peñíscola 1ºC"]';
    ok(JSON.stringify(c.sinBom) === esperado, 'Lee CSV en UTF-8 sin BOM', JSON.stringify(c.sinBom));
    ok(JSON.stringify(c.conBom) === esperado, 'Lee CSV en UTF-8 con BOM', JSON.stringify(c.conBom));
    ok(JSON.stringify(c.ansi) === esperado, 'Lee CSV en Windows-1252 (Excel en español)', JSON.stringify(c.ansi));
    ok(JSON.stringify(c.soloAscii) === '["c","d"]', 'Lee CSV solo ASCII', JSON.stringify(c.soloAscii));
    ok(c.objetos?.['Población'] === 'Peñíscola 1ºC', 'Cabeceras con acentos en CSV UTF-8 sin BOM', JSON.stringify(c.objetos));
    ok(JSON.stringify(r.formula) === '[["A"],[1],[2]]', 'Con fórmulas, lee el valor guardado', JSON.stringify(r.formula));
    ok(r.basuraError !== undefined || Array.isArray(r.basura), 'Un archivo dañado da error controlado', JSON.stringify(r.basura || r.basuraError));
    ok(r.workers >= 5, 'La lectura se hace en el worker aislado', String(r.workers));
    ok(r.contaminado === false, 'Leer archivos no altera Object.prototype');

    // Escritura: plantillas y exportación para Classroom (descarga real y relectura)
    const descargar = async (accion) => {
      const [d] = await Promise.all([pagina.waitForEvent('download', { timeout: 10000 }), pagina.evaluate(accion)]);
      const b64 = fs.readFileSync(await d.path()).toString('base64');
      const filas = await pagina.evaluate(b => { const wb = XLSX.read(b, { type: 'base64' }); return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' }); }, b64);
      return { nombre: d.suggestedFilename(), filas };
    };
    let d = await descargar(() => downloadAlumnosTemplate());
    ok(/\.xlsx$/.test(d.nombre) && d.filas.length > 1, 'Descarga la plantilla de alumnado', JSON.stringify(d));
    d = await descargar(() => downloadCriteriosTemplate());
    ok(/\.xlsx$/.test(d.nombre) && d.filas.length > 1, 'Descarga la plantilla de criterios', JSON.stringify(d).slice(0, 200));
    d = await descargar(() => {
      appState.actividades.push({ id: 'XL', materiaId: appState.materias[0].id, titulo: 'Excel', rubrica: [] });
      document.getElementById('rubrica-actividad-id').value = 'XL';
      tempRubricaEditorState = [{ id: 'i', nombre: 'Ítem', criteriosOficialesIds: [], niveles: [{ puntos: 0, desc: 'Mal' }, { puntos: 3, desc: 'Bien' }] }];
      exportarRubricaClassroom();
    });
    ok(/\.xlsx$/.test(d.nombre) && d.filas.some(f => f[0] === 'Ítem'), 'Exporta la rúbrica para Classroom', JSON.stringify(d.filas).slice(0, 200));

    // Importación de alumnado desde .xlsx por la interfaz
    const bin = await pagina.evaluate(() => {
      const ws = XLSX.utils.aoa_to_sheet([['Nombre', 'Apellidos', 'Grupo', 'Email'], ['Ana', 'Núñez', '4ºA', 'a@x.es']]);
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Alumnado');
      return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
    });
    await pagina.evaluate(() => document.getElementById('modal-importar-alumnos').classList.remove('hidden'));
    await pagina.setInputFiles('#file-excel-alumnos', { name: 'alumnos.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(bin, 'base64') });
    await pagina.waitForSelector('#preview-excel-container:not(.hidden)', { timeout: 10000 }).catch(() => {});
    const opciones = await pagina.evaluate(() => [...document.querySelectorAll('#col-map-nombre option')].map(o => o.value));
    ok(opciones.includes('Nombre') && opciones.includes('Apellidos'), 'Importar alumnado desde .xlsx muestra las columnas', JSON.stringify(opciones));
    ok(errores.length === 0, 'Sin errores en consola tras las pruebas', errores.join(' | '));
  } finally { await navegador.close(); servidor.close(); }
}

(async () => {
  comprobacionesEstaticas();
  await comprobacionesNavegador();
  console.log(fallos ? `\n${fallos} comprobación(es) fallida(s).` : '\nTodas las comprobaciones han pasado.');
  process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
