/* Configuración pública del sitio. NO contiene claves secretas.
   Puedes dejarla vacía y capturar los datos en la pantalla de configuración
   (se guardan solo en tu navegador), o llenarla aquí antes de publicar.

   - spreadsheetId: el ID de tu Google Sheet (la parte entre /d/ y /edit en la URL).
   - clientId: el ID de cliente OAuth de tipo "Aplicación web" (termina en .apps.googleusercontent.com).
   Ninguno de los dos da acceso a la hoja: la hoja sigue privada y solo se lee tras iniciar sesión con tu cuenta. */
window.STS_CONFIG = {
  spreadsheetId: '',
  clientId: '',
  mainGid: 0,              // gid de la pestaña principal (el número después de gid= en la URL)
  cobrosSheet: 'Cobros',   // nombre de la pestaña de registro de cobros
  pollMs: 15000,           // consulta cada 15 segundos
  celebrationMs: 5200,     // duración de cada celebración
  gokuImage: 'assets/goku.jpeg',
  logoImage: 'assets/logo.jpeg'
};
