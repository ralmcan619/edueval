# Comprobaciones automáticas

`comprobar.js` abre EduEval en un Chromium temporal (sin tocar tus datos), crea una contraseña de prueba y verifica:

- que los hashes de la política de seguridad (CSP) de `index.html` y `_headers` coinciden con los scripts en línea (si no, la app no arranca);
- que la página carga sin errores;
- casos fijos del cálculo de notas.

Uso, desde la carpeta del repositorio:

```
npm i -g playwright
npx playwright install chromium
node tests/comprobar.js
```

Termina con «Todas las comprobaciones han pasado» o con la lista de fallos.
