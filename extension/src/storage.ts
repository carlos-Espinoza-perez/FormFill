import { browser } from 'wxt/browser';

export interface ExtensionSettings {
  backendUrl: string;
  apiToken: string;
  userEmail?: string;
  defaultFolderId?: string;
}

const DEFAULT_SETTINGS: ExtensionSettings = {
  backendUrl: 'https://formfill-backend-api.azurewebsites.net',
  apiToken: '',
};

export async function getSettings(): Promise<ExtensionSettings> {
  try {
    const data = await browser.storage.local.get(['backendUrl', 'apiToken', 'userEmail', 'defaultFolderId']);
    return {
      backendUrl: (data.backendUrl as string) || DEFAULT_SETTINGS.backendUrl,
      apiToken: (data.apiToken as string) || '',
      userEmail: (data.userEmail as string) || undefined,
      defaultFolderId: (data.defaultFolderId as string) || undefined,
    };
  } catch (err) {
    console.warn('[FormFill Storage] Error leyendo settings:', err);
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(settings: Partial<ExtensionSettings>): Promise<void> {
  try {
    await browser.storage.local.set(settings);
  } catch (err) {
    console.error('[FormFill Storage] Error guardando settings:', err);
    throw err;
  }
}
