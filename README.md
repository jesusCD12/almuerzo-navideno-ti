# 🎄 Almuerzo Navideño TI 2026 — Pollería GALLO

Aplicación web para registrar los pedidos del almuerzo navideño del equipo de TI.
Los participantes hacen su pedido desde **un único enlace** y el organizador ve
todos los pedidos **en tiempo real** en un panel protegido.

**Costo: S/ 0.00.** Usa solo servicios gratuitos:

| Servicio | Uso | Plan |
|---|---|---|
| GitHub Pages | Alojamiento del sitio estático | Gratis (repositorio público) |
| Firebase Authentication | Sesión anónima (participantes) y correo/contraseña (organizador) | Spark (gratis) |
| Cloud Firestore | Base de datos y actualizaciones en tiempo real | Spark (gratis): 50 000 lecturas y 20 000 escrituras al día, 1 GiB |

No usa Cloud Functions, Hosting de pago, Storage ni ningún servicio que exija el plan
**Blaze**. **No actives la facturación.** Un equipo de unas decenas de personas usa
menos del 1 % de la cuota gratuita diaria.

---

## 1. Estructura de archivos

```
ALMUERZO_NAVIDEÑO/
├── index.html              Interfaz del participante (bienvenida, registro, carta, carrito, confirmación)
├── admin.html              Interfaz del panel del organizador
├── css/
│   └── styles.css          Estilos (tema navideño, adaptable a celulares)
├── js/
│   ├── firebase-config.js  ← AQUÍ pegas la configuración pública de tu proyecto
│   ├── firebase.js         Conexión con Firebase (Auth + Firestore)
│   ├── catalog.js          Catálogo: categorías, productos y precios de referencia
│   ├── validation.js       Validaciones (nombre, cantidades, observaciones)
│   ├── orders.js           Lógica de pedidos (carrito, armado del pedido)
│   ├── money.js            Importes en céntimos y formato PEN
│   ├── summary.js          Consolidados, resumen para el restaurante, CSV
│   ├── ui.js               Íconos, avisos, diálogos, utilidades de interfaz
│   ├── app.js              Lógica de las pantallas del participante
│   └── admin.js            Lógica del panel administrativo
├── firestore.rules         Reglas de seguridad de Firestore (la protección real)
├── firebase.json           Configuración del emulador local (solo para pruebas)
├── package.json            Scripts de pruebas (no se necesita para publicar)
├── .nojekyll               Indica a GitHub Pages que sirva los archivos tal cual
└── tests/
    ├── logic.test.mjs      Pruebas de la lógica (precios, totales, CSV, resumen)
    └── rules.test.mjs      Pruebas de seguridad contra el emulador de Firestore
```

---

## 2. Cómo funciona la seguridad

| Requisito | Cómo se cumple |
|---|---|
| Participantes sin cuentas ni contraseñas | **Firebase Auth anónimo**: el navegador recibe automáticamente un identificador (UID) único y persistente. |
| No ver, modificar ni eliminar pedidos ajenos | Cada pedido se guarda en `orders/{UID}` y las reglas solo permiten acceso cuando el UID del documento coincide con el de la sesión. |
| Panel protegido | El organizador entra con **correo y contraseña** (Firebase Auth) **y** debe existir el documento `admins/{UID}`, que solo se puede crear desde la consola de Firebase. Ninguna contraseña está escrita en el código. |
| Precios protegidos | Los precios oficiales viven en `config/catalog`, que solo el administrador puede escribir. El participante envía solo **productos y cantidades**; las reglas **recalculan el total** con el catálogo oficial y rechazan cualquier diferencia. |
| Sin productos inexistentes, cantidades negativas ni pedidos vacíos | Las reglas exigen al menos 1 producto, solo productos publicados y cantidades enteras de 1 a 20. |
| Sin pedidos duplicados | Un pedido por persona y navegador: el ID del documento es el UID. Además, el panel marca como **“Duplicado?”** los nombres repetidos (por ejemplo, si alguien pidió desde dos dispositivos). |
| Cierre de pedidos | `config/settings` guarda `isOpen` y `deadline`. Las reglas comparan con **la hora del servidor** (`request.time`), así que cerrar la recepción no depende de ocultar botones. |
| Fechas confiables | `createdAt` y `updatedAt` las pone el servidor; no se pueden falsificar. |

### Limitaciones (y por qué son aceptables)

1. **El pedido queda vinculado al navegador y dispositivo.** Si alguien borra los datos
   del navegador o cambia de celular, ya no podrá ver su pedido anterior y podría crear otro.
   El panel marca esos casos como “Duplicado?” y puedes eliminar el que sobre.
   Vincular el pedido entre dispositivos requeriría cuentas con contraseña o enlaces
   por correo, que añaden fricción y el requisito era no pedir cuentas.
2. **Cualquiera que tenga el enlace puede registrar un pedido.** Compártelo solo con el
   equipo. Si aparece un pedido ajeno, elimínalo desde el panel.
3. **Agregar un producto nuevo a la carta** requiere editar `js/catalog.js` **y**
   `firestore.rules` (las listas `allProductIds` y `orderTotal`). La prueba
   `npm run test:logic` avisa si no coinciden. Para cambiar **precios** o disponibilidad
   no hace falta tocar código: se hace desde el panel.

---

## 3. Crear el proyecto gratuito en Firebase

> Necesitas una cuenta de Google. No se pide tarjeta de crédito para el plan Spark.

1. Entra a <https://console.firebase.google.com> → **Crear un proyecto** (o “Agregar proyecto”).
2. Ponle un nombre, por ejemplo `almuerzo-navideno-ti`. Puedes desactivar Google Analytics (no se usa).
3. Verifica que el proyecto diga **Plan Spark** (abajo a la izquierda). **No lo cambies a Blaze.**

### 3.1 Activar Authentication
1. Menú **Compilación → Authentication → Comenzar**.
2. Pestaña **Método de acceso**:
   - Habilita **Anónimo** → Guardar.
   - Habilita **Correo electrónico/contraseña** (solo la primera opción, no “vínculo de correo”) → Guardar.

### 3.2 Crear la base de datos Firestore
1. Menú **Compilación → Firestore Database → Crear base de datos**.
2. Ubicación: elige una cercana, por ejemplo `southamerica-east1 (São Paulo)`. *(No se puede cambiar después.)*
3. Modo: **producción** (bloqueado). Crear.

### 3.3 Publicar las reglas de seguridad
1. En Firestore → pestaña **Reglas**.
2. Borra todo el contenido y pega **todo** el archivo `firestore.rules` de este proyecto.
3. Pulsa **Publicar**.

### 3.4 Registrar la app web y obtener la configuración pública
1. ⚙ **Configuración del proyecto** → pestaña **General** → sección “Tus apps” → ícono **Web `</>`**.
2. Apodo: `almuerzo-web`. **No** marques “Firebase Hosting”. Registrar app.
3. Se muestra un bloque `const firebaseConfig = { ... }`. Copia esos valores en
   `js/firebase-config.js`, reemplazando los textos `REEMPLAZAR…`:

```js
export const firebaseConfig = {
  apiKey: '...',
  authDomain: 'tu-proyecto.firebaseapp.com',
  projectId: 'tu-proyecto',
  storageBucket: 'tu-proyecto.firebasestorage.app',
  messagingSenderId: '...',
  appId: '...',
};
```

> Estos valores son **públicos** (identifican el proyecto, no dan acceso por sí solos).
> **Nunca** pegues en el proyecto claves privadas, archivos de *service account* ni tokens.
> Si quieres compartirme la configuración para revisarla, basta con este bloque.

---

## 4. Configurar el administrador

1. **Authentication → Usuarios → Agregar usuario**: escribe tu correo y una contraseña segura.
2. Copia el **UID de usuario** que aparece en la lista (columna “UID de usuario”).
3. **Firestore Database → Datos → + Iniciar colección**:
   - ID de colección: `admins`
   - ID del documento: **pega el UID**
   - Campo: `role` · tipo string · valor `organizer` → Guardar.
4. Abre `admin.html` en tu sitio publicado e ingresa con ese correo y contraseña.
   *(Si olvidas el paso 3, el panel te muestra tu UID con un botón para copiarlo.)*
5. La primera vez, pulsa **“Crear configuración y carta”**. Esto crea:
   - `config/settings`: restaurante GALLO, recepción **cerrada**, sin fecha límite.
   - `config/catalog`: los precios oficiales de la carta.
6. En el panel:
   - **Datos del evento**: fecha, hora, lugar y total de participantes esperados → *Guardar datos*.
   - **Carta oficial y precios**: incluye los 21 productos. Las gaseosas **Zero** cuestan
     lo mismo que las normales (S/ 7.90). Si la carta publicada en Firestore no tiene algún
     producto oficial, el panel muestra un aviso rojo con el botón
     **“Publicar precios oficiales faltantes”**, que agrega solo los productos que faltan
     sin cambiar los demás precios.
   - **Recepción de pedidos**: configura la **fecha y hora límite** si quieres, y pulsa **Abrir recepción**.

Para agregar otro organizador, repite los pasos 1 a 3 con su cuenta.

---

## 5. Publicar en GitHub Pages (gratis)

1. Crea una cuenta en <https://github.com> si no tienes una.
2. **New repository** → nombre: `almuerzo-navideno-ti` → **Public** → *Create repository*.
   *(GitHub Pages gratuito requiere un repositorio público. Esto no expone datos: los
   pedidos están en Firestore, protegidos por las reglas.)*
3. Sube los archivos de esta carpeta. Tienes dos opciones:
   - **Desde el navegador**: en el repositorio, *Add file → Upload files*, arrastra todo
     el contenido de la carpeta (**excepto `node_modules`**, si existe) → *Commit changes*.
   - **Con Git** (desde esta carpeta):
     ```bash
     git init
     git add .
     git commit -m "Almuerzo Navideño TI 2026"
     git branch -M main
     git remote add origin https://github.com/TU_USUARIO/almuerzo-navideno-ti.git
     git push -u origin main
     ```
4. En el repositorio: **Settings → Pages** → *Source*: **Deploy from a branch** →
   Branch: `main` / carpeta `/ (root)` → **Save**.
5. Espera 1 o 2 minutos. La dirección será:
   `https://TU_USUARIO.github.io/almuerzo-navideno-ti/`
6. **Recomendado**: en Firebase → Authentication → **Configuración → Dominios autorizados**
   → *Agregar dominio* → `TU_USUARIO.github.io`.
7. **Opcional (más protección)**: en <https://console.cloud.google.com/apis/credentials>
   (mismo proyecto) abre la “Browser key” → *Restricciones de aplicaciones*:
   **Sitios web** → agrega `https://TU_USUARIO.github.io/*` (y `http://localhost:8080/*` si
   haces pruebas locales). Es gratis.

Cada vez que cambies un archivo y lo subas a GitHub, el sitio se actualiza solo.

---

## 6. Compartir el enlace

- **Participantes**: `https://TU_USUARIO.github.io/almuerzo-navideno-ti/`
- **Organizador (no lo compartas)**: `https://TU_USUARIO.github.io/almuerzo-navideno-ti/admin.html`

Mensaje sugerido para el grupo:

> 🎄 *Almuerzo Navideño TI 2026* — Pollería GALLO
> Registra tu pedido aquí: https://TU_USUARIO.github.io/almuerzo-navideno-ti/
> Puedes consultarlo y editarlo desde el mismo celular o computadora hasta el cierre.

Antes de enviarlo, revisa que la recepción esté **abierta** y que la carta esté publicada.

---

## 7. Uso diario del panel

- **Indicadores**: participantes esperados, pedidos confirmados, platos, bebidas e importe total.
- **Tabla de pedidos** en tiempo real, con búsqueda por nombre, filtros (con observaciones,
  con o sin bebidas, posibles duplicados, editados o que incluyan un producto),
  detalle de cada pedido y botón para eliminarlo.
- **Exportar CSV**: una fila por producto de cada participante (se abre en Excel).
- **Resumen para restaurante**: consolidado agrupado, total general y observaciones
  individuales, con opciones para **Copiar**, **WhatsApp**, **Descargar CSV** e **Imprimir**.
  El resumen **nunca se envía solo**: tú decides cuándo y a quién mandarlo.
- **Cerrar / Reabrir recepción**. Si la fecha límite ya pasó, al reabrir se quita el límite
  (luego puedes fijar uno nuevo).

Los importes se calculan en céntimos con los precios oficiales vigentes, sin cargos ni
descuentos adicionales.

---

## 8. Pruebas

### 8.1 Automáticas (opcional, para desarrolladores)
Requisitos: Node.js 24+ y, para las reglas, Java 25+ (lo exige el emulador de Firebase).

```bash
npm install
npm run test:logic   # catálogo, importes, validaciones, resumen y CSV (11 pruebas)
npm run test:rules   # reglas de seguridad en el emulador local (19 pruebas)
```

`test:rules` usa el emulador local con un proyecto ficticio (`demo-almuerzo`): no toca tu proyecto real.

**Prueba local completa con emuladores** (sin usar tu proyecto real):
```bash
npx firebase emulators:start --only auth,firestore --project demo-almuerzo
npm run serve        # en otra terminal
# Abre http://localhost:8080/?emulador y http://localhost:8080/admin.html?emulador
```

### 8.2 Lista de pruebas funcionales (hazla tras publicar)

| # | Prueba | Resultado esperado |
|---|---|---|
| 1 | Abrir el enlace con la recepción cerrada | Aviso “Recepción cerrada” y botón deshabilitado |
| 2 | Abrir la recepción en el panel | En la página del participante el aviso desaparece solo, sin recargar |
| 3 | Ingresar solo “Ana” | Pide nombre **y** apellido |
| 4 | Agregar 2 Mostrito brasa pierna + 1 Inca Kola Normal | Total S/ 73.70 (2 × 32.90 + 7.90) |
| 5 | Subir y bajar cantidades, eliminar un producto | Subtotales y total se recalculan |
| 6 | Intentar confirmar un pedido vacío | Botón deshabilitado o mensaje “pedido vacío” |
| 7 | Escribir observaciones y confirmar | Mensaje “¡Pedido confirmado!” con nombre, productos, cantidades, observaciones y total |
| 8 | Mirar el panel | El pedido aparece al instante y los indicadores se actualizan |
| 9 | Recargar la página del participante | Muestra “Mi pedido” (no se perdió) |
| 10 | Editar el pedido y volver a confirmar | El panel lo marca “Editado” y actualiza el total |
| 11 | Abrir el enlace en otro navegador o en una ventana privada | No ve el pedido anterior; ve la pantalla de bienvenida |
| 12 | Pedir 1 Mostrito broaster + 1 Inca Kola Zero | Total S/ 43.80 (Zero a S/ 7.90) |
| 13 | Cerrar la recepción | El participante ya no puede editar ni anular; ve el aviso de cierre |
| 14 | Fijar una fecha límite 2 minutos en el futuro y esperar | Pasada la hora, se muestra el cierre y el servidor rechaza cambios |
| 15 | Reabrir la recepción | El participante vuelve a poder editar |
| 16 | Resumen para restaurante → Copiar / WhatsApp / CSV / Imprimir | Cada opción funciona; WhatsApp abre el chat con el texto **sin enviarlo** |
| 17 | Exportar CSV y abrirlo en Excel | Tildes y montos correctos |
| 18 | Entrar a `admin.html` con una cuenta que no está en `admins` | “Cuenta sin permisos de organizador” |

---

## 9. Preguntas frecuentes

**¿Es seguro que el `apiKey` esté en el código?** Sí. Google lo diseñó así para apps web;
la protección la dan las reglas de Firestore y la autenticación. Para mayor control,
aplica la restricción por sitio web del paso 5.7.

**¿Cómo se paga?** La app no maneja pagos. Coordínalo con el equipo.

**¿Se puede usar al año siguiente?** Sí: borra los pedidos desde el panel (o la colección
`orders` en la consola), cambia la fecha y vuelve a abrir la recepción.
