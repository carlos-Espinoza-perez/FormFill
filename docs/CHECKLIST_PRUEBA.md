# Checklist de Prueba y Verificación Manual de FormFill AI

Sigue esta lista paso a paso para validar el sistema de extremo a extremo en tu entorno con tus credenciales reales de Supabase y OpenAI.

---

### [ ] Paso 1: Crear proyecto en Supabase y ejecutar migración SQL
- **Acción:** Accede al panel de Supabase ([supabase.com](https://supabase.com)), crea un nuevo proyecto Postgres. En el **SQL Editor**, copia y pega el contenido completo de `supabase/migrations/0001_init.sql` y ejecútalo.
- **Resultado esperado:** Se crea la extensión `vector`, las tablas `folders`, `documents`, `chunks`, `profile_fields`, `api_tokens` y la función `match_chunks`.
- **Si falla:** Revisa el mensaje de error en el SQL Editor de Supabase. Asegúrate de que la extensión `vector` (pgvector) esté disponible en tu proyecto.

---

### [ ] Paso 2: Configurar autenticación y crear el único usuario
- **Acción:** En Supabase, ve a **Authentication** -> **Providers** -> **Email**: desactiva la opción *"Allow new users to sign up"* (para asegurar que nadie más pueda registrarse). Luego ve a **Authentication** -> **Users** y pulsa **Add User** -> **Create user** con tu correo y contraseña. Copia el `User UID` generado.
- **Resultado esperado:** Tu usuario queda creado con su UID único y el registro público queda cerrado.
- **Si falla:** Verifica que hayas seleccionado *"Confirm email automatically"* para no requerir verificación de correo.

---

### [ ] Paso 3: Crear el bucket de Storage
- **Acción:** En Supabase, ve a **Storage**, pulsa **New bucket**, nómbralo exactamente `documents` y márcalo como **Private bucket** (NO público).
- **Resultado esperado:** El bucket `documents` aparece listado en Storage.
- **Si falla:** Asegúrate de que el nombre sea exactamente en minúsculas `documents`.

---

### [ ] Paso 4: Copiar credenciales a los archivos `.env`
- **Acción:**
  1. En `backend/.env`:
     - `SUPABASE_URL`: Project URL de Supabase (Settings -> API).
     - `SUPABASE_SERVICE_ROLE_KEY`: Service role secret de Supabase (Settings -> API).
     - `SUPABASE_JWT_SECRET`: JWT Secret de Supabase (Settings -> API -> JWT Settings).
     - `OWNER_USER_ID`: El UID copiado en el Paso 2.
     - `OPENAI_API_KEY`: Tu clave de OpenAI (`sk-...`).
     - `OPENAI_CHAT_MODEL`: `gpt-6-luna`
     - `OPENAI_REASONING_EFFORT`: `low`
     - `OPENAI_EMBEDDING_MODEL`: `text-embedding-3-small`
  2. En `web/.env`:
     - `VITE_SUPABASE_URL`: Project URL de Supabase.
     - `VITE_SUPABASE_ANON_KEY`: Anon public key de Supabase.
     - `VITE_API_BASE_URL`: `http://localhost:8000`
- **Resultado esperado:** Ambos archivos `.env` tienen todas las variables requeridas sin espacios extra.
- **Si falla:** Verifica que no existan comillas innecesarias ni saltos de línea al pegar las claves.

---

### [ ] Paso 5: Comprobación de OpenAI con script de verificación
- **Acción:** Desde el directorio raíz o en `backend/`, ejecuta:
  ```powershell
  backend\.venv\Scripts\python.exe -m app.check_openai
  ```
- **Resultado esperado:** La terminal muestra:
  `[OK] Embeddings generados exitosamente. Dimensión: 1536`
  `[OK] Respuesta del modelo recibida: {'status': 'ok', ...}`
  `¡Todas las verificaciones de OpenAI fueron EXITOSAS!`
- **Si falla:**
  - Si falla en embeddings: Verifica `OPENAI_API_KEY` y saldo disponible en OpenAI.
  - Si falla en Luna: Revisa que tu cuenta tenga acceso al modelo `gpt-6-luna`. Si tu clave no tiene acceso habilitado a Luna todavía, puedes ajustar temporalmente `OPENAI_CHAT_MODEL` en `.env` (ej. a otro modelo de razonamiento) y anotarlo en `docs/decisions.md`.

---

### [ ] Paso 6: Arrancar backend y web en local
- **Acción:**
  - Terminal 1 (Backend):
    ```powershell
    cd a:\FormFill\backend
    .\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
    ```
  - Terminal 2 (Web):
    ```powershell
    cd a:\FormFill\web
    npm run dev
    ```
- **Resultado esperado:**
  - Backend responde `{"status": "ok"}` al abrir `http://localhost:8000/health`.
  - Web abre la pantalla de inicio de sesión en `http://localhost:5173`.
- **Si falla:** Revisa los logs de la terminal correspondiente. En backend, comprueba que `.env` tenga las variables obligatorias sin valores faltantes.

---

### [ ] Paso 7: Iniciar sesión en la web de gestión
- **Acción:** Abre `http://localhost:5173`, ingresa el correo y la contraseña creados en el Paso 2.
- **Resultado esperado:** Acceso exitoso a la pantalla de "Carpetas de Conocimiento".
- **Si falla:** Revisa las credenciales o consulta la consola de DevTools (F12) en la pestaña Red para ver la respuesta de Supabase Auth.

---

### [ ] Paso 8: Crear una carpeta de prueba
- **Acción:** Pulsa "+ Nueva Carpeta", escribe un nombre (ej. `Curso Inteligencia Artificial`) y presiona "Crear".
- **Resultado esperado:** La carpeta aparece en la lista con fecha de creación.
- **Si falla:** Revisa la consola de red para peticiones a `POST http://localhost:8000/folders`.

---

### [ ] Paso 9: Subir documentos de ejemplo (PPTX y PDF)
- **Acción:** Haz clic en la carpeta para abrirla. Arrastra a la zona de subida los dos archivos de prueba provistos en `docs/sample/`:
  - `docs/sample/curso_ia.pptx`
  - `docs/sample/guia_estudio.pdf`
- **Resultado esperado:** Los documentos aparecen de inmediato en estado "En espera" o "Procesando...".

---

### [ ] Paso 10: Verificar estados 'Listo' y recuento de unidades
- **Acción:** Observa la tabla (se actualiza automáticamente cada 3 segundos).
- **Resultado esperado:** Al cabo de unos segundos, ambos documentos pasan al estado verde `✓ Listo`. Se muestra el tamaño y el número de unidades procesadas (ej. 2 diapositivas en el PPTX, 1 página en el PDF).
- **Si falla:** Si un documento pasa a `✕ Error`, coloca el cursor sobre el estado para ver el mensaje. Revisa los logs en la terminal del backend (`uvicorn`) para ver si hubo un fallo en el bucket de Storage o al llamar a la API de embeddings.

---

### [ ] Paso 11: Llenar el perfil de datos personales
- **Acción:** En la barra superior, haz clic en **Perfil Personal**. Completa al menos los campos:
  - `nombre_completo`: Tu nombre (ej. Carlos Pérez)
  - `correo_electronico`: Tu correo
  - `carrera`: Tu carrera o ingeniería
  Pulsa **Guardar Cambios**.
- **Resultado esperado:** Mensaje verde de éxito "Perfil guardado correctamente.".
- **Si falla:** Revisa la consola y logs del backend en `PUT /profile`.

---

### [ ] Paso 12: Crear y copiar un Token de API
- **Acción:** En la barra superior, haz clic en **Tokens de API**. Escribe un nombre (ej. `Prueba Chrome`) y pulsa **Generar Token**.
- **Resultado esperado:** Aparece un recuadro verde con un token con prefijo `ffa_...`. Haz clic en **Copiar**.
- **Si falla:** Revisa la consola y logs del backend en `POST /tokens`.

---

### [ ] Paso 13: Cargar la extensión en Google Chrome
- **Acción:**
  1. En `a:\FormFill\extension`, ejecuta si no lo has hecho: `npm run build:chrome`.
  2. Abre Chrome y navega a `chrome://extensions/`.
  3. Activa la casilla **Modo de desarrollador** (esquina superior derecha).
  4. Haz clic en **Cargar descomprimida** y selecciona la carpeta:
     `a:\FormFill\extension\.output\chrome-mv3`
- **Resultado esperado:** La extensión "FormFill AI" aparece listada y habilitada.
- **Si falla:** Verifica que la ruta seleccionada contenga `manifest.json`.

---

### [ ] Paso 14: Configurar la extensión
- **Acción:**
  1. En la lista de extensiones de Chrome, pulsa en el icono de FormFill AI o haz clic derecho -> **Opciones**.
  2. En "URL del Backend", ingresa `http://localhost:8000`.
  3. En "Token de API", pega el token `ffa_...` copiado en el Paso 12.
  4. Pulsa **Probar conexión**.
  5. En el desplegable de carpetas, selecciona `Curso Inteligencia Artificial` y pulsa **Guardar**.
- **Resultado esperado:** Mensaje verde "¡Conexión exitosa! Se encontraron N carpetas." y configuración guardada.
- **Si falla:** Comprueba que el backend esté corriendo en el puerto 8000 y que no haya bloqueos de firewall local.

---

### [ ] Paso 15: Abrir un formulario real de Google Forms
- **Acción:** Abre cualquier formulario de Google Forms en vista de respuesta (`/viewform`), preferiblemente uno de prueba creado por ti con preguntas de texto, opción múltiple, casillas y fecha.
- **Resultado esperado:** En la esquina inferior derecha aparece el botón flotante circular azul 📝 de FormFill AI.
- **Si falla:** Asegúrate de que la URL contenga `/viewform`. En modo de edición `/edit` el panel no se activa por diseño.

---

### [ ] Paso 16: Analizar formulario y revisar respuestas propuestas
- **Acción:**
  1. Haz clic en el botón flotante 📝.
  2. Selecciona la carpeta de referencia (o deja la predeterminada).
  3. Haz clic en **Analizar formulario**.
- **Resultado esperado:**
  - El panel pasa a estado de carga y luego a **Revisión**.
  - Se muestra la lista de preguntas detectadas con la respuesta propuesta, la insignia de confianza (Alta, Media, Baja) y la fuente citada (ej. `curso_ia.pptx (Diapositiva 1)`).
  - Cada respuesta es un campo editable.
  - Las preguntas sin contexto muestran `null` con una nota explicativa y quedan desmarcadas.
- **Si falla:**
  - Si aparece error de conexión: Revisa el token en la página de opciones.
  - Si el parser no detectó preguntas: Activa el modo depuración en la consola de la página del formulario (`localStorage.formfillDebug = '1'`) y recarga la página. Consulta la sección de Mantenimiento de Selectores más abajo.

---

### [ ] Paso 17: Aplicar respuestas al formulario
- **Acción:**
  1. Modifica alguna respuesta en el panel si lo deseas.
  2. Haz clic en **Aplicar al formulario**.
- **Resultado esperado:**
  - Las respuestas seleccionadas se aplican directamente a los campos visuales de Google Forms (inputs, radios, casillas).
  - El panel muestra el resumen: *"N rellenadas, M omitidas, 0 con error"*.
  - **CRÍTICO:** La extensión NUNCA hace clic en "Enviar", "Siguiente" ni "Atrás". El control final permanece en tus manos.

---

### [ ] Paso 18: Repetir prueba en Firefox de escritorio
- **Acción:**
  1. Abre Firefox y entra en `about:debugging#/runtime/this-firefox`.
  2. Haz clic en **Cargar complemento temporal...**.
  3. Selecciona el archivo `manifest.json` dentro de `a:\FormFill\extension\.output\firefox-mv2`.
  4. Repite los pasos 14 a 17.
- **Resultado esperado:** Mismo comportamiento idéntico que en Chrome.

---

### [ ] Paso 19: Prueba en Firefox para Android (opcional / móvil)
- **Acción:**
  1. Conecta el teléfono por USB con Depuración USB habilitada.
  2. Instala `adb` en tu PC y verifica que reconozca el dispositivo (`adb devices`).
  3. Para que el teléfono acceda al backend local, levanta un túnel seguro HTTPS (por ejemplo `cloudflared tunnel --url http://localhost:8000`).
  4. En `extension/`, ejecuta:
     ```bash
     npx web-ext run --target=firefox-android --android-device=<ID_DISPOSITIVO>
     ```
  5. En las opciones de la extensión en Firefox Android, coloca la URL HTTPS del túnel y tu token. Abre el formulario en el móvil.
- **Resultado esperado:** La hoja inferior táctil (bottom sheet) se adapta a la pantalla móvil con botones grandes de fácil pulsación (≥44px).

---

## Procedimiento de mantenimiento cuando Google Forms cambie su DOM

Si con futuras actualizaciones de Google Forms el parser no reconoce algún tipo de pregunta:

1. **Activar modo depuración:** En la consola de DevTools de la página del formulario, escribe:
   ```js
   localStorage.formfillDebug = '1';
   ```
2. **Guardar el HTML real para pruebas:**
   - Abre DevTools (F12) -> pestaña Elements.
   - Localiza la etiqueta `<form>` o el contenedor principal de preguntas.
   - Haz clic derecho -> **Copy** -> **Copy outerHTML**.
   - Pega el código en un nuevo archivo: `extension/tests/fixtures/real_form_update.html`.
3. **Ajustar selectores:**
   - Edita únicamente el archivo centralizado `extension/src/forms/selectors.ts`.
   - Ajusta los roles ARIA o etiquetas correspondientes.
4. **Validar:**
   - En `extension/`, ejecuta `npm test`. Los tests correrán contra los fixtures sin necesidad de probar a mano en la web.
   - Compila con `npm run build:chrome` y `npm run build:firefox`.
