import { SELECTORS } from './selectors';
import type { Question, QuestionType, ScaleConfig, GridConfig } from './types';

/**
 * Calcula un hash numérico simple y estable para strings.
 */
function simpleHash(text: string): string {
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = (hash << 5) - hash + text.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(36).slice(0, 6);
}

/**
 * Extrae texto visible limpio de un elemento ignorando scripts/estilos.
 */
function getCleanText(el: Element | null): string {
  if (!el) return '';
  return (el.textContent || '').trim().replace(/\s+/g, ' ');
}

/**
 * Extrae y parsea FB_PUBLIC_LOAD_DATA_ del contexto de Google Forms si está disponible.
 * Esto permite conocer todas las opciones de los dropdowns antes de que se abran en el DOM.
 */
export function extractFbPublicData(rootDoc?: Document | null): Record<string, string[]> {
  const optionsMap: Record<string, string[]> = {};
  try {
    let rawData: any = null;

    if (typeof window !== 'undefined') {
      const win = window as any;
      if (win.wrappedJSObject && win.wrappedJSObject.FB_PUBLIC_LOAD_DATA_) {
        rawData = win.wrappedJSObject.FB_PUBLIC_LOAD_DATA_;
      } else if (win.FB_PUBLIC_LOAD_DATA_) {
        rawData = win.FB_PUBLIC_LOAD_DATA_;
      }
    }

    const doc = rootDoc || (typeof document !== 'undefined' ? document : null);
    if (!rawData && doc) {
      const scripts = Array.from(doc.querySelectorAll('script'));
      for (const script of scripts) {
        const text = script.textContent || '';
        const marker = 'FB_PUBLIC_LOAD_DATA_';
        const markerIdx = text.indexOf(marker);
        if (markerIdx !== -1) {
          const start = text.indexOf('[', markerIdx);
          if (start !== -1) {
            let depth = 0;
            let inString = false;
            let escape = false;
            let end = -1;
            for (let i = start; i < text.length; i++) {
              const char = text[i];
              if (escape) {
                escape = false;
                continue;
              }
              if (char === '\\') {
                escape = true;
                continue;
              }
              if (char === '"') {
                inString = !inString;
                continue;
              }
              if (!inString) {
                if (char === '[') depth++;
                else if (char === ']') {
                  depth--;
                  if (depth === 0) {
                    end = i + 1;
                    break;
                  }
                }
              }
            }
            if (end !== -1) {
              try {
                rawData = JSON.parse(text.slice(start, end));
                if (rawData) break;
              } catch (e) {
                console.warn('[FormFill AI] JSON.parse en bracket balance falló:', e);
              }
            }
          }
        }
      }
    }

    if (rawData && Array.isArray(rawData) && rawData[1] && Array.isArray(rawData[1][1])) {
      const itemsList = rawData[1][1];
      for (const item of itemsList) {
        if (!Array.isArray(item)) continue;
        const title = (item[1] || '').trim();
        const payload = item[4];
        if (title && Array.isArray(payload) && payload[0] && Array.isArray(payload[0][1])) {
          const rawOpts = payload[0][1];
          const opts: string[] = [];
          for (const opt of rawOpts) {
            if (Array.isArray(opt) && opt[0]) {
              const optStr = String(opt[0]).trim();
              const lower = optStr.toLowerCase();
              if (optStr && lower !== 'elegir' && lower !== 'choose' && lower !== 'elige') {
                opts.push(optStr);
              }
            }
          }
          if (opts.length > 0) {
            optionsMap[title.toLowerCase()] = opts;
          }
        }
      }
    }
  } catch (err) {
    console.warn('[FormFill AI] Error al procesar FB_PUBLIC_LOAD_DATA_:', err);
  }

  return optionsMap;
}

/**
 * Parsea el formulario visible en el documento y devuelve la lista de Question.
 */
export function parseForm(root: Document | Element = document): Question[] {
  const isDebug = typeof window !== 'undefined' && window.localStorage?.getItem('formfillDebug') === '1';
  const ownerDoc = root instanceof Document ? root : root.ownerDocument || (typeof document !== 'undefined' ? document : null);
  const publicOptionsMap = extractFbPublicData(ownerDoc);
  const items = Array.from(root.querySelectorAll(SELECTORS.itemContainer));
  const questions: Question[] = [];

  items.forEach((item, index) => {
    try {
      const headingEl = item.querySelector(SELECTORS.heading);
      if (!headingEl) {
        // Puede ser un encabezado decorativo de sección o imagen sin pregunta
        return;
      }

      // Título y requerido
      const titleRaw = getCleanText(headingEl);
      const isRequired = !!item.querySelector(SELECTORS.requiredAsterisk) || titleRaw.endsWith('*');
      const title = titleRaw.replace(/\s*\*$/, '').trim();

      // Descripción opcional
      const descEl = item.querySelector(SELECTORS.description);
      const description = descEl ? getCleanText(descEl) : undefined;

      const questionId = `q_${index}_${simpleHash(title)}`;

      // 1. Detección de subida de archivos (no soportado en v1)
      if (item.querySelector(SELECTORS.fileUpload)) {
        questions.push({
          id: questionId,
          type: 'file_upload',
          title,
          description,
          required: isRequired,
        });
        return;
      }

      // 2. Detección de Desplegable (Dropdown / Select)
      const listbox = item.querySelector(SELECTORS.dropdownListbox);
      const nativeSelect = item.querySelector<HTMLSelectElement>('select');
      if (listbox || nativeSelect) {
        const options: string[] = [];

        // Si es un <select> HTML nativo
        if (nativeSelect) {
          Array.from(nativeSelect.options).forEach((opt) => {
            const lower = (opt.textContent || opt.value || '').trim().toLowerCase();
            if (lower && lower !== 'elegir' && lower !== 'choose' && lower !== 'elige') {
              options.push((opt.textContent || opt.value || '').trim());
            }
          });
        }

        // Si hay opciones ya en el DOM de Google Forms
        if (options.length === 0) {
          const optionsEls = item.querySelectorAll(SELECTORS.dropdownOption);
          optionsEls.forEach((opt) => {
            const text = getCleanText(opt);
            const lower = text.toLowerCase();
            if (text && lower !== 'elegir' && lower !== 'choose' && lower !== 'elige') {
              options.push(text);
            }
          });
        }

        // Si aún no hay opciones, buscar en el mapa extraído de FB_PUBLIC_LOAD_DATA_
        if (options.length === 0) {
          const lowerTitle = title.toLowerCase();
          const matchKey = Object.keys(publicOptionsMap).find(
            (k) => k === lowerTitle || lowerTitle.includes(k) || k.includes(lowerTitle)
          );
          if (matchKey && publicOptionsMap[matchKey]) {
            options.push(...publicOptionsMap[matchKey]);
          }
        }

        questions.push({
          id: questionId,
          type: 'dropdown',
          title,
          description,
          required: isRequired,
          options: options.length > 0 ? options : undefined,
        });
        return;
      }

      // 3. Detección de Cuadrícula (Grid)
      const radioGroups = Array.from(item.querySelectorAll(SELECTORS.radioGroup));
      const colHeaders = Array.from(item.querySelectorAll(SELECTORS.gridColumnHeader));
      if (radioGroups.length > 1 || (colHeaders.length > 0 && item.querySelectorAll('tr').length > 1)) {
        const rows: string[] = [];
        const columns: string[] = colHeaders.map((c) => getCleanText(c)).filter(Boolean);

        radioGroups.forEach((rg) => {
          const rowLabel = rg.getAttribute('aria-label') || getCleanText(rg.querySelector(SELECTORS.gridRowHeader));
          if (rowLabel) rows.push(rowLabel);
        });

        const isMulti = item.querySelectorAll(SELECTORS.checkboxOption).length > 0;
        questions.push({
          id: questionId,
          type: isMulti ? 'grid_multi' : 'grid_single',
          title,
          description,
          required: isRequired,
          grid: { rows, columns },
        });
        return;
      }

      // 4. Detección de Grupo de Radio (Opción múltiple vs Escala lineal)
      const singleRadioGroup = item.querySelector(SELECTORS.radioGroup);
      if (singleRadioGroup) {
        const radioEls = Array.from(singleRadioGroup.querySelectorAll(SELECTORS.radioOption));
        const rawOptions = radioEls
          .map((r) => r.getAttribute('data-value') || r.getAttribute('aria-label') || getCleanText(r))
          .filter(Boolean);

        // Comprobar si es Escala Lineal (opciones numéricas consecutivas, ej: 1, 2, 3, 4, 5, incluso con etiquetas "1, Bajo", etc.)
        const extractedNumbers = rawOptions.map((opt) => {
          const m = opt.trim().match(/^(\d+)/);
          return m ? parseInt(m[1], 10) : NaN;
        });
        const isScale =
          extractedNumbers.length > 1 &&
          extractedNumbers.every((n) => !isNaN(n)) &&
          extractedNumbers.every((n, i) => i === 0 || n > extractedNumbers[i - 1]);

        if (isScale) {
          const min = Math.min(...extractedNumbers);
          const max = Math.max(...extractedNumbers);

          const scale: ScaleConfig = { min, max };
          questions.push({
            id: questionId,
            type: 'linear_scale',
            title,
            description,
            required: isRequired,
            scale,
          });
          return;
        }

        // Opción múltiple estándar
        const hasOther = rawOptions.some((opt) => opt.toLowerCase().includes('otro') || opt.toLowerCase().includes('other'));
        questions.push({
          id: questionId,
          type: 'multiple_choice',
          title,
          description,
          required: isRequired,
          options: rawOptions,
          has_other_option: hasOther,
        });
        return;
      }

      // 5. Detección de Casillas (Checkboxes)
      const checkboxes = Array.from(item.querySelectorAll(SELECTORS.checkboxOption));
      if (checkboxes.length > 0) {
        const rawOptions = checkboxes
          .map((c) => c.getAttribute('data-value') || c.getAttribute('aria-label') || getCleanText(c))
          .filter(Boolean);
        const hasOther = rawOptions.some((opt) => opt.toLowerCase().includes('otro') || opt.toLowerCase().includes('other'));

        questions.push({
          id: questionId,
          type: 'checkboxes',
          title,
          description,
          required: isRequired,
          options: rawOptions,
          has_other_option: hasOther,
        });
        return;
      }

      // 6. Detección de Fecha y Hora
      if (item.querySelector(SELECTORS.dateInput)) {
        questions.push({
          id: questionId,
          type: 'date',
          title,
          description,
          required: isRequired,
        });
        return;
      }

      if (item.querySelector(SELECTORS.timeInput)) {
        questions.push({
          id: questionId,
          type: 'time',
          title,
          description,
          required: isRequired,
        });
        return;
      }

      // 7. Detección de Texto (Párrafo vs Respuesta corta)
      const textarea = item.querySelector(SELECTORS.textArea);
      if (textarea) {
        questions.push({
          id: questionId,
          type: 'paragraph',
          title,
          description,
          required: isRequired,
        });
        return;
      }

      const textInput = item.querySelector(SELECTORS.textInput);
      if (textInput) {
        questions.push({
          id: questionId,
          type: 'short_text',
          title,
          description,
          required: isRequired,
        });
        return;
      }

      // 8. Tipo desconocido
      questions.push({
        id: questionId,
        type: 'unknown',
        title,
        description,
        required: isRequired,
      });
    } catch (err) {
      if (isDebug) {
        console.error(`[FormFill Debug] Error parseando item #${index}:`, err, item.outerHTML);
      }
    }
  });

  if (isDebug) {
    console.log('[FormFill Debug] Preguntas parseadas:', questions);
  }

  return questions;
}
