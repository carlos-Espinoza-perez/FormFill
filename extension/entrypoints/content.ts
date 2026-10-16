import { defineContentScript } from 'wxt/sandbox';
import { FormFillPanel } from '../src/ui/panel';

export default defineContentScript({
  matches: ['https://docs.google.com/forms/*'],
  main() {
    const href = window.location.href;
    // Solo activar en vista de formulario público o tras enviar (/viewform o /formResponse)
    // En páginas de edición (/edit, /responses) no hacer nada
    if (!href.includes('/viewform') && !href.includes('/formResponse')) {
      return;
    }

    console.log('[FormFill AI] Inicializando panel en Google Forms...');
    new FormFillPanel();
  },
});
