import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: '.',
  manifest: {
    name: 'FormFill AI',
    description: 'Completa formularios de Google Forms usando tus documentos personales con IA.',
    version: '1.0.0',
    permissions: [
      'storage',
      'activeTab',
      'https://formfill-backend-api.azurewebsites.net/*',
      'https://ocjznurxdjprfyaqdwig.supabase.co/*',
      'https://docs.google.com/*',
      '<all_urls>',
    ],
    host_permissions: [
      'https://formfill-backend-api.azurewebsites.net/*',
      'https://ocjznurxdjprfyaqdwig.supabase.co/*',
      'https://docs.google.com/*',
      '<all_urls>',
    ],
    commands: {
      stealth_fill: {
        suggested_key: {
          default: 'Alt+A',
          mac: 'Alt+A',
        },
        description: 'Autocompletar formulario en segundo plano',
      },
      toggle_folder_menu: {
        suggested_key: {
          default: 'Alt+Shift+A',
          mac: 'Alt+Shift+A',
        },
        description: 'Abrir selector de grupo de archivos',
      },
    },
    browser_specific_settings: {
      gecko: {
        id: 'formfill-ai@tudominio.local',
        strict_min_version: '115.0',
      },
      gecko_android: {
        strict_min_version: '115.0',
      },
    },
  },
});
