import { browser } from 'wxt/browser';
import type { AnswerResponse, FolderSummary, Question } from './forms/types';

export interface AnswerPayload {
  folder_id: string;
  form_title: string;
  questions: Question[];
}

export interface LoginResult {
  token: string;
  user_id: string;
  user_email: string;
  folders: FolderSummary[];
}

export type ExtensionMessage =
  | { type: 'GET_FOLDERS' }
  | { type: 'GET_ANSWER'; payload: AnswerPayload }
  | { type: 'SIMULATE_ANSWER'; payload: AnswerPayload }
  | { type: 'LOGIN'; payload: { email: string; password: string; backendUrl?: string } }
  | { type: 'LOGOUT' }
  | { type: 'OPEN_OPTIONS' };

export type ExtensionResponse<T> =
  | { success: true; data: T }
  | { success: false; error: string; code?: string };

/**
 * Función de mensajería desde content script o panel hacia background script.
 */
export async function sendToBackground<T>(message: ExtensionMessage): Promise<T> {
  const res = (await browser.runtime.sendMessage(message)) as ExtensionResponse<T>;
  if (!res) {
    throw new Error('No se recibió respuesta del script en segundo plano');
  }
  if (!res.success) {
    throw new Error(res.error || 'Error en la comunicación con el backend');
  }
  return res.data;
}

/**
 * Llamada real al backend para obtener carpetas (usada en background o en opciones).
 */
export async function apiGetFolders(backendUrl: string, token: string): Promise<FolderSummary[]> {
  const url = `${backendUrl.replace(/\/+$/, '')}/ext/folders`;
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  });

  if (!res.ok) {
    let msg = `Error ${res.status}: ${res.statusText}`;
    try {
      const errJson = await res.json();
      if (errJson?.error?.message) msg = errJson.error.message;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }

  return res.json();
}

/**
 * Llamada real al backend para responder preguntas (usada en background).
 */
export async function apiPostAnswer(
  backendUrl: string,
  token: string,
  payload: AnswerPayload
): Promise<AnswerResponse> {
  const url = `${backendUrl.replace(/\/+$/, '')}/ext/answer`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 55000);

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (netErr: unknown) {
    if (netErr instanceof Error && netErr.name === 'AbortError') {
      throw new Error('Tiempo de espera agotado (55s). Intenta pulsar Alt+A nuevamente.');
    }
    throw netErr;
  } finally {
    clearTimeout(timeoutId);
  }

  if (!res.ok) {
    let msg = `Error ${res.status}: ${res.statusText}`;
    let code = `HTTP_${res.status}`;
    try {
      const errJson = await res.json();
      if (errJson?.error?.message) msg = errJson.error.message;
      if (errJson?.error?.code) code = errJson.error.code;
    } catch {
      // ignore
    }
    const err = new Error(msg) as Error & { code?: string };
    err.code = code;
    throw err;
  }

  return res.json();
}

/**
 * Iniciar sesión con email y contraseña, obteniendo el token y las carpetas del usuario.
 */
export async function apiLogin(backendUrl: string, email: string, password: string): Promise<LoginResult> {
  const cleanUrl = backendUrl.replace(/\/+$/, '');

  // Intento 1: Llamar al endpoint /ext/login del backend
  try {
    const res = await fetch(`${cleanUrl}/ext/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ email: email.trim(), password }),
    });

    if (res.ok) {
      return await res.json();
    }

    if (res.status === 401 || res.status === 403) {
      let msg = 'Credenciales inválidas. Revisa tu correo y contraseña.';
      try {
        const errJson = await res.json();
        if (errJson?.error?.message) msg = errJson.error.message;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
  } catch (err: unknown) {
    if (err instanceof Error && (err.message.includes('Credenciales') || err.message.includes('Acceso denegado'))) {
      throw err;
    }
    console.warn('[FormFill] Fallo en /ext/login, intentando vía Supabase Auth directo...', err);
  }

  // Intento 2 (Fallback): Supabase Auth REST directo + registro de token en backend
  const SUPABASE_URL = 'https://ocjznurxdjprfyaqdwig.supabase.co';
  const SUPABASE_ANON_KEY =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9janpudXJ4ZGpwcmZ5YXFkd2lnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTIxMTgxMzMsImV4cCI6MjEwNzY5NDEzM30.aJbKfsvbP3qMaUQ5aZWINXkm-Cx5uejmdk6N6_C4O9Y';

  const authRes = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ email: email.trim(), password }),
  });

  if (!authRes.ok) {
    let msg = 'Credenciales inválidas. Revisa tu correo y contraseña.';
    try {
      const errJson = await authRes.json();
      if (errJson?.error_description) msg = errJson.error_description;
      else if (errJson?.msg) msg = errJson.msg;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }

  const authData = await authRes.json();
  const jwt = authData.access_token;
  const user = authData.user;

  // Crear token de API en el backend usando el JWT
  const tokenRes = await fetch(`${cleanUrl}/tokens`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${jwt}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ name: 'Extensión Móvil' }),
  });

  if (!tokenRes.ok) {
    let msg = `Error al registrar token de extensión (${tokenRes.status})`;
    try {
      const errJson = await tokenRes.json();
      if (errJson?.error?.message) msg = errJson.error.message;
      else if (errJson?.detail) msg = typeof errJson.detail === 'string' ? errJson.detail : JSON.stringify(errJson.detail);
    } catch {
      // ignore
    }
    throw new Error(msg);
  }

  const tokenData = await tokenRes.json();
  const apiToken = tokenData.token;

  // Obtener carpetas con el nuevo token
  const folders = await apiGetFolders(cleanUrl, apiToken);

  return {
    token: apiToken,
    user_id: user.id,
    user_email: user.email || email,
    folders,
  };
}
