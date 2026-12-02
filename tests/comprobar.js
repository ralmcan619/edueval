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
  } finally { await navegador.close(); servidor.close(); }
}

(async () => {
  comprobacionesEstaticas();
  await comprobacionesNavegador();
  console.log(fallos ? `\n${fallos} comprobación(es) fallida(s).` : '\nTodas las comprobaciones han pasado.');
  process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
