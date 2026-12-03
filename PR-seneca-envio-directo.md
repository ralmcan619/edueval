Título: Recibir el alumnado de Séneca directamente desde la extensión (v2.32)

## Resumen
- EduEval escucha los mensajes de la extensión EduEval-Séneca (repositorio aparte `edueval-seneca`)
  y abre el asistente «Importar de Séneca» con el alumnado recibido, sin elegir ningún archivo.
- Acusa recibo a la extensión (`edueval-seneca/recibido`, con `ok` y el error si lo hay). Los
  reintentos del mismo envío no abren el asistente dos veces.
- Si EduEval está bloqueada, guarda el envío en memoria y abre el asistente al desbloquear. Si hay
  otra ventana abierta (por ejemplo el aviso de copias del primer uso), espera a que se cierre. Si
  hay una corrección sin guardar, solo avisa.
- El archivo .json sigue funcionando como alternativa. Ayuda y textos actualizados.

## Motivo
Hasta ahora había que descargar un .json en Séneca e importarlo. Con la extensión basta con «Leer»
y «Enviar a EduEval» con la sesión de Séneca abierta.

## Seguridad
- Solo se aceptan mensajes de la propia ventana (`ev.source === window`) con el tipo exacto y un id
  corto. El contenido pasa por la misma validación que el archivo (`validarArchivoSeneca`).
- Nada se guarda hasta que el docente confirma en el asistente. No hay peticiones nuevas a otros
  dominios ni cambios en la CSP más allá de los hashes. No cambia el formato de los datos.

## Comprobaciones
- Antes (main, v2.31): `node tests/comprobar.js`, todas correctas.
- Después: todas correctas, con 5 nuevas de «Envío directo»: acuse y apertura, reintento, contenido
  no válido, mensajes ajenos y bloqueo/desbloqueo.
- Extensión (`edueval-seneca/tests/comprobar.js`, recorrido completo con la extensión cargada en
  Edge): todas correctas, incluida «el asistente no se abre encima de otra ventana».
- Pendiente: prueba real en Séneca (entorno de formación) con la extensión instalada.

## Riesgos
- Si otra extensión del navegador enviara un mensaje con el mismo formato, EduEval abriría el
  asistente con esos datos. Aun así, nada se guarda sin la confirmación del docente.
- Hashes de la CSP recalculados en `index.html` y `_headers`; `sw.js` VERSION `2.32-…`.
