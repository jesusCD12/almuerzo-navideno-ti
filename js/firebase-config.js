/**
 * CONFIGURACIÓN PÚBLICA DE FIREBASE
 * ---------------------------------------------------------------
 * Reemplaza los valores con los de TU proyecto:
 *   Consola de Firebase → ⚙ Configuración del proyecto → General →
 *   "Tus apps" → App web (</>) → "Configuración del SDK" → opción "Config".
 *
 * Estos valores son PÚBLICOS por diseño (identifican el proyecto; no
 * son contraseñas). La seguridad real la dan las reglas de Firestore
 * (`firestore.rules`) y Firebase Authentication.
 *
 * NUNCA pegues aquí claves privadas, archivos de cuenta de servicio
 * (service account JSON) ni tokens de administración.
 */
export const firebaseConfig = {
  apiKey: 'AIzaSyAxWlydOsXi5fVUlyTDm400pE3BW3uzkdg',
  authDomain: 'almuerzo-navideno-ti-2026.firebaseapp.com',
  projectId: 'almuerzo-navideno-ti-2026',
  storageBucket: 'almuerzo-navideno-ti-2026.firebasestorage.app',
  messagingSenderId: '228834364001',
  appId: '1:228834364001:web:ad0d82a1938feed0797820',
};
