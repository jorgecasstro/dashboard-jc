# Dashboard de cobros · Sol Transportation Solutions LLC

Sitio estático (HTML/CSS/JS, sin build) para GitHub Pages. Lee tu Google Sheet cada ~15 s y muestra totales, tabla por agente y la celebración con Goku cuando se registra un cobro nuevo.

```
index.html          Página
config.js           Configuración pública (IDs, no secretos)
css/styles.css
js/core.js          Lógica: lectura por encabezado, totales, celebraciones, verificación cruzada
js/sheets.js        Conexión a Google Sheets (OAuth, solo lectura)
js/celebration.js   Goku + billetes
js/demo.js          Hoja FICTICIA para la demostración (?demo=1)
js/app.js
assets/logo.jpeg    Logo de Sol
assets/goku.jpeg    Imagen de la celebración
apps-script/Code.gs Script que pegas en tu hoja
tests/core.test.js  Pruebas (node tests/core.test.js)
```

## Cómo funciona

- **«Cobros»** es la única fuente de montos. Cada cobro tiene `ID`, `FechaHora`, `Agente`, `MontoUSD`, `AgentID` (oculta) y `Nota`.
- Cada agente tiene un **AgentID** estable en una columna auxiliar oculta al final de la pestaña principal. Los cobros se ligan al AgentID, no al nombre: si renombras o reordenas filas, el historial sigue con el agente.
- `Today`, `Week1`–`Week4` y `MonthlyCharged` son fórmulas que suman «Cobros» (zona horaria de la hoja). `Today` ya está dentro del mes y no se suma otra vez; el mes y las semanas salen del mismo registro, así que ningún monto cuenta dos veces.
- Semanas: 1–7, 8–14, 15–21 y 22–fin de mes (constante `WEEK_STARTS` en `Code.gs`).
- El dashboard lee los valores de la hoja (con el formato de `Fee`, `BrokerRecord`, `CompanyRecord`) y además recalcula hoy y mes desde «Cobros». Si no coinciden, o hay IDs de cobro repetidos, muestra una línea de aviso en el pie.
- Celebración: una por cada **ID de cobro nuevo**, en orden. Al abrir o recargar solo se fija la línea base. Corregir un monto, renombrar o editar una meta no cambia ningún ID, así que no dispara a Goku. Un cobro con `#nocelebrar` en `Nota`, o con monto 0 o negativo, tampoco.

## Paso 1 · Preparar Google Sheets

1. Abre tu hoja → **Extensiones → Apps Script**.
2. Borra el contenido y pega `apps-script/Code.gs`. Si el `gid` de tu pestaña principal no es 0, cambia `MAIN_SHEET_GID` arriba.
3. (Opcional) Engranaje ⚙ → «Mostrar archivo de manifiesto» y pega `apps-script/appsscript.json`.
4. Guarda y recarga la hoja. Aparece el menú **Cobros**.
5. **Cobros → 1) Configurar hoja** (autoriza la primera vez). Crea la pestaña «Cobros», la columna oculta AgentID, el desplegable de agentes y las fórmulas en celdas vacías.
6. Si ya tenías montos fijos en Week1–Week4: **Cobros → 2) Migrar acumulados existentes (una vez)**. Hace una copia «Respaldo …», registra cada monto semanal como un cobro `#nocelebrar` y pasa esas columnas a fórmulas. `Today` y `MonthlyCharged` fijos no se migran porque ya forman parte de las semanas. Si hoy es día 1, 8, 15 o 22, lo migrado de esa semana también cae en `Today`.
7. **Cobros → 3) Activar actualización automática** (una vez). Instala el disparador de edición y uno por minuto que asignan IDs, fecha/hora y mantienen sincronizados los nombres.

Uso diario: en «Cobros», elige el agente en el desplegable y escribe el monto. El ID y la fecha/hora se llenan solos. Para un agente nuevo, escribe su nombre en la pestaña principal. Si tu hoja ya usa otro criterio de semanas, ajusta `WEEK_STARTS` antes del paso 5.

No pongas una fila de totales con algo en `Name` en la pestaña principal: el dashboard la tomaría por un agente.

## Paso 2 · Permiso de lectura (Google Cloud)

La hoja puede seguir privada. El dashboard pide tu autorización con Google y solo lee.

1. <https://console.cloud.google.com> → crea un proyecto.
2. **APIs y servicios → Biblioteca → Google Sheets API → Habilitar.**
3. **Pantalla de consentimiento de OAuth**: tipo *Externo*, nombre de la app, tu correo. Estado *En pruebas* y agrega tu correo en **Usuarios de prueba**. Scope: `.../auth/spreadsheets.readonly`.
4. **Credenciales → Crear credenciales → ID de cliente de OAuth → Aplicación web.**
5. En **Orígenes autorizados de JavaScript** agrega `https://USUARIO.github.io` (solo el origen, sin la ruta del repositorio). Para probar en tu computadora agrega también `http://localhost:8080`.
6. Copia el **ID de cliente** (`…apps.googleusercontent.com`). No es un secreto. No crees ni uses «secreto de cliente» ni claves de API.

## Paso 3 · Publicar en GitHub Pages

1. Crea un repositorio en GitHub y sube todo el contenido de esta carpeta (en la raíz). `apps-script/` y `tests/` pueden quedarse; no se usan en el sitio.
2. **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)` → Save.**
3. En 1–2 minutos queda en `https://USUARIO.github.io/REPOSITORIO/`. Las rutas son relativas, así que funciona bajo ese subdirectorio.

## Paso 4 · Conectar el dashboard

Elige una opción:

- **A. Pantalla de configuración (recomendada: nada queda en el repositorio).** Abre la URL. Pega la URL de tu hoja, el ID de cliente y el gid, y pulsa *Guardar y conectar*. Se guardan solo en tu navegador. Luego pulsa *Conectar con Google* y acepta. Repite en cada navegador o dispositivo nuevo.
- **B. Editar `config.js` antes de publicar.** Llena `spreadsheetId` y `clientId`. Ninguno de los dos da acceso a la hoja (sigue privada y exige tu cuenta), pero quedan visibles en el repositorio.

Detalles de la conexión:

- El token de Google dura 1 hora y no se guarda. Antes de vencer, el dashboard intenta renovarlo en silencio. Si tu navegador bloquea esa ventana emergente, aparece un botón *Conectar con Google* en el pie y el dashboard conserva la última lectura con su hora. Permitir ventanas emergentes para `github.io` evita el botón.
- Si falla la conexión, se conservan los datos anteriores y el pie dice «Sin conexión · última lectura HH:MM:SS».
- Para la demostración sin hoja, abre `…/?demo=1`: datos y fechas ficticios, con un panel para simular cobros, correcciones, renombres y agentes nuevos.

## Verificación antes de usarlo

Ejecuta `node tests/core.test.js` (14 pruebas sobre la hoja ficticia). Cubren: agregar un agente sin tocar código, renombrar conservando cobros, reordenar filas, dos cobros seguidos = dos celebraciones en orden, corregir un monto o una meta sin celebración, ningún cobro duplicado y total mensual igual al registro.

Con tu hoja real, prueba una vez: registra un cobro de prueba (debe aparecer Goku y sumar), corrige su monto (el total cambia, sin Goku), renómbralo y bórralo; confirma que `MonthlyCharged` de la hoja y el total del dashboard coinciden.

## Problemas frecuentes

| Síntoma | Causa y solución |
|---|---|
| «Sin permiso para esta hoja» | Autorizaste con otra cuenta. Entra con la que ve la hoja. |
| «Rango no válido» | Falta la pestaña «Cobros» (paso 1) o cambia `cobrosSheet` en `config.js`. |
| `redirect_uri_mismatch` / `origin_mismatch` | El origen de GitHub Pages no está en *Orígenes autorizados* (paso 2.5). |
| «Google no verificó esta aplicación» | Normal en modo *En pruebas*: *Avanzado → Continuar*. |
| Aviso «sin columna AgentID» | Ejecuta *Cobros → 1) Configurar hoja*. |
| `Today` no cambia a medianoche | El paso 1.5 pone el recálculo cada minuto; revisa Archivo → Configuración → Cálculo. |
| Se copió una fila de «Cobros» | El pie avisa «ID repetido» y la fila se marca en rojo. Bórrala: la fórmula de la hoja la sumaría dos veces. |
