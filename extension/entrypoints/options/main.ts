import { browser } from 'wxt/browser';
import { getSettings, saveSettings } from '../../src/storage';
import { apiGetFolders, sendToBackground } from '../../src/api';
import type { FolderSummary } from '../../src/forms/types';

document.addEventListener('DOMContentLoaded', async () => {
  const backendUrlInput = document.getElementById('backendUrl') as HTMLInputElement;
  const apiTokenInput = document.getElementById('apiToken') as HTMLInputElement;
  const defaultFolderSelect = document.getElementById('defaultFolder') as HTMLSelectElement;
  const btnTest = document.getElementById('btnTest') as HTMLButtonElement;
  const btnSave = document.getElementById('btnSave') as HTMLButtonElement;
  const btnLogin = document.getElementById('btnLogin') as HTMLButtonElement;
  const loginEmail = document.getElementById('loginEmail') as HTMLInputElement;
  const loginPassword = document.getElementById('loginPassword') as HTMLInputElement;
  const statusMsg = document.getElementById('statusMsg') as HTMLDivElement;

  function showStatus(text: string, isError = false) {
    statusMsg.textContent = text;
    statusMsg.className = `status-msg ${isError ? 'status-error' : 'status-success'}`;
  }

  // Cargar settings iniciales
  const settings = await getSettings();
  backendUrlInput.value = settings.backendUrl || 'https://formfill-backend-api.azurewebsites.net';
  apiTokenInput.value = settings.apiToken || '';
  if (settings.userEmail && loginEmail) {
    loginEmail.value = settings.userEmail;
  }

  btnLogin?.addEventListener('click', async () => {
    const email = loginEmail.value.trim();
    const pass = loginPassword.value;
    const url = backendUrlInput.value.trim() || 'https://formfill-backend-api.azurewebsites.net';

    if (!email || !pass) {
      showStatus('Por favor ingresa tu correo y contraseña.', true);
      return;
    }

    try {
      btnLogin.disabled = true;
      btnLogin.textContent = 'Iniciando sesión...';
      const res = await sendToBackground<{ email: string; folders: FolderSummary[]; selectedFolderId?: string }>({
        type: 'LOGIN',
        payload: { email, password: pass, backendUrl: url },
      });

      const updated = await getSettings();
      apiTokenInput.value = updated.apiToken;
      backendUrlInput.value = updated.backendUrl;

      defaultFolderSelect.innerHTML = '<option value="">(Sin carpeta por defecto)</option>';
      res.folders.forEach((f) => {
        const opt = document.createElement('option');
        opt.value = f.id;
        opt.textContent = `${f.name} (${f.ready_documents} documentos)`;
        if (res.selectedFolderId && f.id === res.selectedFolderId) {
          opt.selected = true;
        }
        defaultFolderSelect.appendChild(opt);
      });

      showStatus(`¡Sesión iniciada correctamente como ${res.email}! Token generado y carpetas listas.`);
    } catch (err: unknown) {
      showStatus(`Error al iniciar sesión: ${err instanceof Error ? err.message : String(err)}`, true);
    } finally {
      btnLogin.disabled = false;
      btnLogin.textContent = 'Iniciar sesión automáticamente';
    }
  });

  async function requestHostPermission(urlStr: string) {
    try {
      const url = new URL(urlStr);
      const originPattern = `${url.protocol}//${url.hostname}/*`;
      if (browser.permissions?.request) {
        await browser.permissions.request({ origins: [originPattern] });
      }
    } catch (e) {
      console.warn('No se pudo solicitar permiso de host:', e);
    }
  }

  async function loadFolders(url: string, token: string, selectedId?: string) {
    try {
      btnTest.disabled = true;
      btnTest.textContent = 'Conectando...';

      await requestHostPermission(url);
      const folders: FolderSummary[] = await apiGetFolders(url, token);

      defaultFolderSelect.innerHTML = '<option value="">(Sin carpeta por defecto)</option>';
      folders.forEach((f) => {
        const opt = document.createElement('option');
        opt.value = f.id;
        opt.textContent = `${f.name} (${f.ready_documents} documentos)`;
        if (selectedId && f.id === selectedId) {
          opt.selected = true;
        }
        defaultFolderSelect.appendChild(opt);
      });

      showStatus(`¡Conexión exitosa! Se encontraron ${folders.length} carpetas.`);
    } catch (err: unknown) {
      showStatus(`Error de conexión: ${err instanceof Error ? err.message : String(err)}`, true);
    } finally {
      btnTest.disabled = false;
      btnTest.textContent = 'Probar conexión';
    }
  }

  if (settings.apiToken) {
    await loadFolders(settings.backendUrl, settings.apiToken, settings.defaultFolderId);
  }

  btnTest.addEventListener('click', async () => {
    const url = backendUrlInput.value.trim();
    const token = apiTokenInput.value.trim();
    if (!url || !token) {
      showStatus('Por favor ingresa la URL del backend y el token de API.', true);
      return;
    }
    await loadFolders(url, token, defaultFolderSelect.value);
  });

  btnSave.addEventListener('click', async () => {
    const url = backendUrlInput.value.trim();
    const token = apiTokenInput.value.trim();
    const folderId = defaultFolderSelect.value;

    if (!url) {
      showStatus('La URL del backend es requerida.', true);
      return;
    }

    try {
      btnSave.disabled = true;
      await requestHostPermission(url);
      await saveSettings({
        backendUrl: url,
        apiToken: token,
        defaultFolderId: folderId || undefined,
      });
      showStatus('Configuración guardada correctamente.');
    } catch (err: unknown) {
      showStatus(`Error al guardar: ${err instanceof Error ? err.message : String(err)}`, true);
    } finally {
      btnSave.disabled = false;
    }
  });
});
