# FormFill AI

> Sistema personal para autocompletar formularios de Google Forms (cuestionarios y registros) mediante IA y recuperación aumentada por documentos (RAG) basados en carpetas temáticas.

---

## 📥 Descargas Directas de la Extensión (Release v1.0.0)

| Navegador | Descarga | Instrucciones Rápidas |
| :--- | :--- | :--- |
| **Google Chrome (PC)** | [⬇️ **formfill-chrome.zip**](https://github.com/carlos-Espinoza-perez/FormFill/releases/download/v1.0.0/formfill-chrome.zip) | 1. Descomprime el archivo `.zip`<br>2. Ve a `chrome://extensions`<br>3. Activa **Modo de desarrollador** (arriba a la derecha)<br>4. Clic en **Cargar descomprimida** y selecciona la carpeta descomprimida. |
| **Mozilla Firefox (Android / PC)** | [⬇️ **formfill-firefox.zip**](https://github.com/carlos-Espinoza-perez/FormFill/releases/download/v1.0.0/formfill-firefox.zip) | En PC: Ve a `about:debugging#/runtime/this-firefox` $\rightarrow$ **Cargar complemento temporal...** $\rightarrow$ Selecciona el `.zip`.<br>En Android: Abre `about:debugging` e instala el `.zip`. |

---

## 1. ¿Qué es FormFill AI?

**FormFill AI** es una solución privada y monousuario diseñada para ayudarte a completar cuestionarios académicos y formularios de registro en Google Forms utilizando como base de conocimiento tus propios documentos (presentaciones PPTX, PDFs, documentos DOCX, apuntes en texto o Markdown) y un perfil de datos personales precargado.

### Principio de diseño central
> **La extensión propone, el usuario confirma.**
> La extensión jamás envía el formulario y nunca hace clic en "Enviar", "Siguiente", "Atrás" ni "Borrar formulario". El usuario siempre mantiene el control total.

---

## 2. Arquitectura del Sistema

```
+-----------------------------------------------------------------------------------+
|                           Google Forms (Navegador)                                |
|                                                                                   |
|  [Content Script (Shadow DOM)]                    [Background Script (WXT)]       |
|    - Botón flotante y panel bottom sheet             - Puente fetch sin CORS      |
|    - Parser DOM (roles ARIA)                         - Gestión de credenciales    |
|    - Filler nativo (sin envío automático)                                         |
+-------------------------------------------------------------^---------------------+
                                                              | HTTP (/ext/*)
                                                              | (Bearer Token SHA-256)
                                                              v
+-----------------------------------------------------------------------------------+
|                              Backend (FastAPI)                                    |
|                                                                                   |
|  - Auth: Verificación de JWT Supabase (Web) y hash SHA-256 (Extensión)            |
|  - Rate Limiter en memoria (30 req/min por token)                                 |
|  - Parsing: PPTX (diapositivas), PDF (páginas), DOCX, TXT, MD                     |
|  - Chunking exacto sin cruce de unidades + Embeddings (text-embedding-3-small)    |
|  - Retrieval: Supabase pgvector (match_chunks con similitud de coseno)            |
|  - Answering: Lotes de 15 preguntas con Responses API / gpt-6-luna                |
|  - Validación de respuestas y citas directas a documentos fuente                  |
+-----------------------------------^-----------------------^-----------------------+
                                    |                       |
                                    | (Service Role Key)    | HTTP (/folders, /tokens...)
                                    v                       v (Bearer Supabase JWT)
+---------------------------------------+       +-----------------------------------+
|           Supabase Cloud              |       |          Web de Gestión           |
|                                       |       |      (React, Vite, Tailwind)      |
|  - Base de Datos Postgres             |       |                                   |
|  - Extensión pgvector (1536 dim)      |       |  - Login sin registro público     |
|  - Bucket privado Storage: 'documents'|       |  - Gestión de carpetas y archivos |
|  - Supabase Auth (HS256)              |       |  - Perfil de datos personales     |
+---------------------------------------+       |  - Generador de tokens de API     |
                                                +-----------------------------------+
```

---

## 3. Configuración de Supabase Paso a Paso

1. **Crear proyecto:** Entra a [supabase.com](https://supabase.com) y crea un nuevo proyecto Postgres.
2. **Ejecutar migración inicial:**
   - Abre el **SQL Editor** en Supabase.
   - Copia y ejecuta el archivo [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql).
   - Esto habilita la extensión `vector`, crea las tablas (`folders`, `documents`, `chunks`, `profile_fields`, `api_tokens`) y la función RPC `match_chunks`.
3. **Cerrar el registro público:**
   - En el menú lateral, ve a **Authentication** -> **Providers** -> **Email**.
   - Desmarca la opción **"Allow new users to sign up"** (así nadie más podrá registrarse).
4. **Crear el único usuario:**
   - En **Authentication** -> **Users**, pulsa **Add User** -> **Create user**.
   - Introduce tu correo y contraseña. Copia el `User UID` asignado (lo necesitarás para `OWNER_USER_ID`).
5. **Crear el bucket de almacenamiento:**
   - Ve a **Storage** -> **New bucket**.
   - Nombre: `documents` (exactamente en minúsculas).
   - Tipo: **Private bucket** (NO público).
6. **Obtener credenciales:**
   - En **Project Settings** -> **API**:
     - `Project URL` (para `SUPABASE_URL` y `VITE_SUPABASE_URL`)
     - `anon public` (para `VITE_SUPABASE_ANON_KEY`)
     - `service_role secret` (para `SUPABASE_SERVICE_ROLE_KEY` del backend)
     - `JWT Secret` (para `SUPABASE_JWT_SECRET` del backend)

---

## 4. Variables de Entorno

### Backend (`backend/.env`)

```ini
SUPABASE_URL=https://tu-proyecto.supabase.co
SUPABASE_SERVICE_ROLE_KEY=tu_service_role_key_aqui
SUPABASE_JWT_SECRET=tu_jwt_secret_aqui
OWNER_USER_ID=tu_user_uid_de_supabase_aqui
OPENAI_API_KEY=sk-tu-clave-de-openai
OPENAI_CHAT_MODEL=gpt-6-luna
OPENAI_REASONING_EFFORT=low
OPENAI_EMBEDDING_MODEL=text-embedding-3-small
EMBEDDING_DIM=1536
WEB_ORIGIN=http://localhost:5173
MAX_UPLOAD_MB=25
MAX_QUESTIONS_PER_REQUEST=60
RATE_LIMIT_PER_MIN=30
```

> **Nota sobre dimensiones:** Si en el futuro cambias `OPENAI_EMBEDDING_MODEL` por un modelo con otra dimensión distinta a 1536, debes generar una nueva migración SQL para alterar la columna `vector(...)` de la tabla `chunks` y la función `match_chunks`, y reprocesar los documentos existentes.

### Web (`web/.env`)

```ini
VITE_SUPABASE_URL=https://tu-proyecto.supabase.co
VITE_SUPABASE_ANON_KEY=tu_anon_public_key_aqui
VITE_API_BASE_URL=http://localhost:8000
```

---

## 5. Ejecución en Local

### 1. Preparar Backend (Python)

```powershell
# Crear y activar entorno virtual
python -m venv backend\.venv
.\backend\.venv\Scripts\Activate.ps1

# Instalar dependencias
pip install -r backend\requirements.txt

# Comprobación de OpenAI (embeddings y modelo de razonamiento)
python -m app.check_openai

# Iniciar servidor FastAPI
cd backend
uvicorn app.main:app --reload --port 8000
```
Verifica que responda abriendo en tu navegador: `http://localhost:8000/health`.

### 2. Iniciar Web de Gestión (React)

```powershell
cd web
npm install
npm run dev
```
Accede a `http://localhost:5173` e inicia sesión con tu usuario.

---

## 6. Compilación e Instalación de la Extensión

La extensión está desarrollada sobre **WXT** con compatibilidad universal para Chrome y Firefox.

### Google Chrome (Escritorio)

```powershell
cd extension
npm install
npm run build:chrome
```

1. Abre Google Chrome y ve a `chrome://extensions/`.
2. Activa el interruptor **Modo de desarrollador** (arriba a la derecha).
3. Haz clic en **Cargar descomprimida**.
4. Selecciona el directorio: `a:\FormFill\extension\.output\chrome-mv3`.

### Mozilla Firefox (Escritorio)

```powershell
cd extension
npm run build:firefox
```

1. Abre Firefox y navega a `about:debugging#/runtime/this-firefox`.
2. Haz clic en **Cargar complemento temporal...**.
3. Selecciona el archivo `manifest.json` dentro de: `a:\FormFill\extension\.output\firefox-mv2`.

### Firefox para Android

1. **Entorno de desarrollo vía USB:**
   - Conecta el dispositivo Android al PC con un cable USB.
   - Habilita la **Depuración USB** en las opciones de desarrollador de Android.
   - Asegúrate de tener instalado `adb` y ejecuta `adb devices` para verificar que el teléfono sea reconocido.
   - Dado que el backend local corre en tu PC, levanta un túnel HTTPS (ej. `cloudflared tunnel --url http://localhost:8000` o ngrok) para que el teléfono pueda comunicarse con la API de forma segura.
   - Ejecuta desde `extension/`:
     ```bash
     npx web-ext run --target=firefox-android --android-device=<ID_DEL_DISPOSITIVO>
     ```
2. **Uso diario en Android:**
   - Las versiones estables de Firefox para Android restringen la instalación de complementos locales sin firmar. Para uso diario, se recomienda usar **Firefox Nightly** con una colección personalizada de complementos en Mozilla Add-ons (AMO), o empaquetar y autofirmar la extensión como complemento no listado (*unlisted extension*) desde el portal de desarrolladores de Mozilla.

---

## 7. Despliegue en Producción

- **Backend (FastAPI):**
  - Compatible con plataformas como **Render**, **Railway** o **Fly.io**.
  - Comando de inicio: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`.
  - Asegúrate de configurar todas las variables de entorno de `backend/.env.example` en el panel de tu proveedor.
  - Actualiza `WEB_ORIGIN` con el dominio HTTPS donde esté alojada la Web de gestión para permitir CORS.
- **Web de Gestión (Vite):**
  - Desplegable en **Vercel**, **Netlify** o **Cloudflare Pages**.
  - Build command: `npm run build`.
  - Output directory: `dist`.
  - Configura `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` y `VITE_API_BASE_URL` apuntando a la URL HTTPS de tu backend en producción.

---

## 8. Privacidad y Seguridad

- **Tratamiento de Datos e IA:** Los fragmentos de tus documentos y los datos de tu perfil personal se transmiten a OpenAI (Responses API) como contexto estructurado únicamente al solicitar respuestas para un formulario. Se recomienda **no subir documentos con información confidencial de terceros, contraseñas ni secretos financieros**.
- **Almacenamiento del Token en el Navegador:** El token de la extensión se guarda localmente en el almacenamiento del navegador (`storage.local`) sin cifrar. No compartas tu perfil de navegador con personas no autorizadas.
- **Base de Datos y Tokens:** La base de datos almacena únicamente el hash SHA-256 de los tokens (`token_hash`). El token en texto plano (`ffa_...`) se muestra una sola vez al usuario al momento de su creación.
- **Seguridad en la Ingesta:** Todos los endpoints y consultas de base de datos están estrictamente aislados por `user_id`. El backend valida los formatos y restringe los archivos a un tamaño máximo de 25 MB.

---

## 9. Mantenimiento y Actualización de Selectores del DOM

Google Forms utiliza clases ofuscadas que pueden cambiar periódicamente. Por esa razón, **todos los selectores del DOM están centralizados en un único archivo:**
📁 [`extension/src/forms/selectors.ts`](extension/src/forms/selectors.ts)

### Procedimiento si Google Forms cambia su estructura:
1. Activa el modo de depuración en la consola de la página del formulario abierto:
   ```javascript
   localStorage.formfillDebug = '1';
   ```
2. Inspecciona el elemento con DevTools (F12), copia el HTML del contenedor `<form>` y guárdalo en `extension/tests/fixtures/`.
3. Corrige o añade los selectores correspondientes en `extension/src/forms/selectors.ts` utilizando atributos semánticos y roles ARIA.
4. Ejecuta las pruebas automáticas:
   ```powershell
   cd extension
   npm test
   ```
5. Vuelve a compilar la extensión (`npm run build:chrome` o `npm run build:firefox`).
