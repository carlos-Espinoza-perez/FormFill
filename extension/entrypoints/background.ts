import { defineBackground } from 'wxt/sandbox';
import { browser } from 'wxt/browser';
import { apiGetFolders, apiPostAnswer, apiLogin, type ExtensionMessage, type ExtensionResponse } from '../src/api';
import { getSettings, saveSettings } from '../src/storage';
import type { Answer, AnswerResponse, Question } from '../src/forms/types';

/**
 * Generador de respuestas falsas para la Fase 1 (modo simulado)
 */
export function generateMockAnswers(questions: Question[]): AnswerResponse {
  const answers: Answer[] = questions.map((q) => {
    switch (q.type) {
      case 'short_text':
        return {
          question_id: q.id,
          value: 'Carlos Pérez',
          confidence: 0.95,
          sources: [{ document: 'CV_Ejemplo.pdf', label: 'Página 1' }],
        };
      case 'paragraph':
        return {
          question_id: q.id,
          value: 'Respuesta sintética de prueba generada automáticamente por FormFill AI.',
          confidence: 0.90,
          sources: [{ document: 'Resumen.docx', label: 'Sección 2' }],
        };
      case 'multiple_choice':
      case 'dropdown':
        return {
          question_id: q.id,
          value: q.options && q.options.length > 0 ? q.options[0] : null,
          confidence: 0.88,
          sources: [{ document: 'Tema1.pptx', label: 'Diapositiva 3' }],
        };
      case 'checkboxes':
        return {
          question_id: q.id,
          value: q.options && q.options.length > 0 ? [q.options[0]] : null,
          confidence: 0.85,
          sources: [{ document: 'Tema1.pptx', label: 'Diapositiva 5' }],
        };
      case 'linear_scale':
        return {
          question_id: q.id,
          value: q.scale ? String(Math.floor((q.scale.min + q.scale.max) / 2)) : '3',
          confidence: 0.92,
          sources: [{ document: 'Evaluacion.pdf', label: 'Página 2' }],
        };
      case 'date':
        return {
          question_id: q.id,
          value: '2026-10-15',
          confidence: 0.99,
          sources: [{ document: 'Perfil.txt', label: 'Bloque 1' }],
        };
      case 'time':
        return {
          question_id: q.id,
          value: '14:30',
          confidence: 0.99,
          sources: [{ document: 'Perfil.txt', label: 'Bloque 1' }],
        };
      case 'grid_single': {
        const gridMap: Record<string, string> = {};
        if (q.grid) {
          q.grid.rows.forEach((row) => {
            if (q.grid?.columns.length) {
              gridMap[row] = q.grid.columns[0];
            }
          });
        }
        return {
          question_id: q.id,
          value: Object.keys(gridMap).length > 0 ? gridMap : null,
          confidence: 0.80,
          sources: [{ document: 'Rubrica.pdf', label: 'Página 4' }],
        };
      }
      case 'grid_multi': {
        const gridMap: Record<string, string[]> = {};
        if (q.grid) {
          q.grid.rows.forEach((row) => {
            if (q.grid?.columns.length) {
              gridMap[row] = [q.grid.columns[0]];
            }
          });
        }
        return {
          question_id: q.id,
          value: Object.keys(gridMap).length > 0 ? gridMap : null,
          confidence: 0.80,
          sources: [{ document: 'Rubrica.pdf', label: 'Página 4' }],
        };
      }
      case 'file_upload':
      case 'unknown':
      default:
        return {
          question_id: q.id,
          value: null,
          confidence: 0,
          sources: [],
          note: 'Tipo no soportado o desconocido en la versión 1.',
        };
    }
  });

  return { answers };
}


export default defineBackground(() => {
  browser.runtime.onMessage.addListener((message: unknown, _sender: unknown, sendResponse: (res: unknown) => void) => {
    const extMsg = message as ExtensionMessage;
    (async () => {
      try {
        if (extMsg.type === 'OPEN_OPTIONS') {
          if (browser.runtime.openOptionsPage) {
            await browser.runtime.openOptionsPage();
          }
          sendResponse({ success: true, data: null });
          return;
        }

        if (extMsg.type === 'SIMULATE_ANSWER') {
          const mock = generateMockAnswers(extMsg.payload.questions);
          sendResponse({ success: true, data: mock });
          return;
        }

        const settings = await getSettings();

        if (extMsg.type === 'LOGIN') {
          const backendUrl = extMsg.payload.backendUrl || settings.backendUrl;
          const loginData = await apiLogin(backendUrl, extMsg.payload.email, extMsg.payload.password);

          const defaultFolder = loginData.folders.length > 0 ? loginData.folders[0].id : undefined;
          await saveSettings({
            backendUrl,
            apiToken: loginData.token,
            userEmail: loginData.user_email,
            defaultFolderId: defaultFolder,
          });

          sendResponse({
            success: true,
            data: {
              email: loginData.user_email,
              folders: loginData.folders,
              selectedFolderId: defaultFolder,
            },
          });
          return;
        }

        if (extMsg.type === 'LOGOUT') {
          await saveSettings({
            apiToken: '',
            userEmail: undefined,
            defaultFolderId: undefined,
          });
          sendResponse({ success: true, data: null });
          return;
        }

        if (extMsg.type === 'GET_FOLDERS') {
          if (!settings.apiToken) {
            sendResponse({
              success: false,
              error: 'Token no configurado. Ve a las opciones de la extensión para ingresar tu token de API.',
              code: 'NO_TOKEN',
            });
            return;
          }
          const folders = await apiGetFolders(settings.backendUrl, settings.apiToken);
          sendResponse({ success: true, data: folders });
          return;
        }

        if (extMsg.type === 'GET_ANSWER') {
          if (!settings.apiToken) {
            sendResponse({
              success: false,
              error: 'Token no configurado. Configúralo en las opciones de la extensión.',
              code: 'NO_TOKEN',
            });
            return;
          }
          const answer = await apiPostAnswer(settings.backendUrl, settings.apiToken, extMsg.payload);
          sendResponse({ success: true, data: answer });
          return;
        }

        sendResponse({ success: false, error: 'Mensaje no reconocido' });
      } catch (err: unknown) {
        const error = err as Error & { code?: string };
        sendResponse({
          success: false,
          error: error.message || 'Error interno en script de fondo',
          code: error.code || 'UNKNOWN_ERROR',
        });
      }
    })();

    return true; // Respuesta asíncrona
  });

  // Escuchar atajos de teclado globales de la extensión
  if (browser.commands && browser.commands.onCommand) {
    browser.commands.onCommand.addListener(async (command) => {
      try {
        const tabs = await browser.tabs.query({ active: true, currentWindow: true });
        if (tabs[0]?.id) {
          browser.tabs.sendMessage(tabs[0].id, { type: 'COMMAND', command });
        }
      } catch (e) {
        console.warn('[FormFill AI] Error enviando comando a pestaña:', e);
      }
    });
  }
});
