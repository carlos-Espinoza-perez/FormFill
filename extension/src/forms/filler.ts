import { SELECTORS } from './selectors';
import type { Answer, Question, FillResult } from './types';

/**
 * Espera una cantidad de milisegundos.
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Asigna texto usando el descriptor nativo de HTMLInputElement / HTMLTextAreaElement
 * y despacha eventos 'input', 'change' y 'blur' con bubbles: true.
 */
function setNativeValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');

  if (descriptor && descriptor.set) {
    descriptor.set.call(element, value);
  } else {
    element.value = value;
  }

  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
  element.dispatchEvent(new Event('blur', { bubbles: true }));
}

/**
 * Normaliza cadenas para comparación flexible (sin tildes, minúsculas, sin incisos tipo "A) ").
 */
function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^[a-zA-Z0-9][\).\s\-]+/, '')
    .trim();
}

/**
 * Despacha la secuencia completa de eventos de puntero y ratón necesaria
 * para que los componentes dinámicos de Google Forms respondan correctamente.
 */
function dispatchClickSequence(element: HTMLElement): void {
  let clientX = 0;
  let clientY = 0;
  try {
    const rect = element.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      clientX = Math.round(rect.left + rect.width / 2);
      clientY = Math.round(rect.top + rect.height / 2);
    }
  } catch {}

  const eventInit: any = {
    bubbles: true,
    cancelable: true,
    composed: true,
    view: typeof window !== 'undefined' ? window : null,
    clientX,
    clientY,
    screenX: clientX,
    screenY: clientY,
    pageX: clientX,
    pageY: clientY,
    button: 0,
    buttons: 1,
    isPrimary: true,
  };

  try {
    if (typeof PointerEvent !== 'undefined') {
      element.dispatchEvent(new PointerEvent('pointerdown', eventInit));
    }
  } catch {}
  try {
    element.dispatchEvent(new MouseEvent('mousedown', eventInit));
  } catch {}
  try {
    if (typeof PointerEvent !== 'undefined') {
      element.dispatchEvent(new PointerEvent('pointerup', eventInit));
    }
  } catch {}
  try {
    element.dispatchEvent(new MouseEvent('mouseup', eventInit));
  } catch {}
  element.click();

  // También disparar clic en elemento de contenido interno (span o content)
  try {
    const inner = element.querySelector('content, span, div.exportContent');
    if (inner && inner !== element) {
      (inner as HTMLElement).click();
    }
  } catch {}
}

/**
 * Aplica una respuesta a un elemento de formulario sin tocar botones de navegación ni envío.
 */
export async function fillQuestion(
  item: Element,
  question: Question,
  answer: Answer
): Promise<FillResult> {
  if (answer.value === null || answer.value === undefined) {
    return { question_id: question.id, status: 'skipped', message: 'Sin respuesta propuesta' };
  }

  try {
    switch (question.type) {
      case 'short_text': {
        const input = item.querySelector<HTMLInputElement>(SELECTORS.textInput);
        if (!input) return { question_id: question.id, status: 'failed', message: 'Input de texto no encontrado' };
        setNativeValue(input, String(answer.value));
        await sleep(60);
        return {
          question_id: question.id,
          status: input.value === String(answer.value) ? 'filled' : 'failed',
        };
      }

      case 'paragraph': {
        const textarea = item.querySelector<HTMLTextAreaElement>(SELECTORS.textArea);
        if (!textarea) return { question_id: question.id, status: 'failed', message: 'Textarea no encontrado' };
        setNativeValue(textarea, String(answer.value));
        await sleep(60);
        return {
          question_id: question.id,
          status: textarea.value === String(answer.value) ? 'filled' : 'failed',
        };
      }

      case 'multiple_choice':
      case 'linear_scale': {
        const targetRaw = String(answer.value).trim();
        const targetNorm = normalizeText(targetRaw);
        const radios = Array.from(item.querySelectorAll<HTMLElement>(SELECTORS.radioOption));

        let matchedRadio: HTMLElement | null = null;
        // 1. Coincidencia exacta
        for (const radio of radios) {
          const val = (radio.getAttribute('data-value') || radio.getAttribute('aria-label') || radio.textContent || '').trim().toLowerCase();
          if (val === targetRaw.toLowerCase()) {
            matchedRadio = radio;
            break;
          }
        }

        // 2. Coincidencia normalizada
        if (!matchedRadio) {
          for (const radio of radios) {
            const val = normalizeText(radio.getAttribute('data-value') || radio.getAttribute('aria-label') || radio.textContent || '');
            if (val === targetNorm) {
              matchedRadio = radio;
              break;
            }
          }
        }

        // 3. Coincidencia específica para escala lineal por número inicial
        if (!matchedRadio && question.type === 'linear_scale') {
          for (const radio of radios) {
            const val = (radio.getAttribute('data-value') || radio.getAttribute('aria-label') || radio.textContent || '').trim();
            const m = val.match(/^(\d+)/);
            if (m && m[1] === targetRaw) {
              matchedRadio = radio;
              break;
            }
          }

          // 4. Fallback por índice numérico en la escala
          if (!matchedRadio && question.scale) {
            const num = parseInt(targetRaw, 10);
            if (!isNaN(num)) {
              const idx = num - question.scale.min;
              if (idx >= 0 && idx < radios.length) {
                matchedRadio = radios[idx];
              }
            }
          }
        }

        // 5. Coincidencia parcial / substring
        if (!matchedRadio) {
          for (const radio of radios) {
            const val = normalizeText(radio.getAttribute('data-value') || radio.getAttribute('aria-label') || radio.textContent || '');
            if (val.includes(targetNorm) || targetNorm.includes(val)) {
              matchedRadio = radio;
              break;
            }
          }
        }

        if (!matchedRadio) {
          return { question_id: question.id, status: 'failed', message: `Opción "${answer.value}" no encontrada` };
        }

        const isChecked = matchedRadio.getAttribute('aria-checked') === 'true';
        if (!isChecked) {
          dispatchClickSequence(matchedRadio);
          await sleep(60);
        }

        const updatedChecked = matchedRadio.getAttribute('aria-checked') === 'true';
        return { question_id: question.id, status: updatedChecked ? 'filled' : 'failed' };
      }

      case 'checkboxes': {
        const rawAnswers = Array.isArray(answer.value) ? answer.value : [String(answer.value)];
        const targetNorms = rawAnswers.map((v) => normalizeText(String(v)));
        const checkboxes = Array.from(item.querySelectorAll<HTMLElement>(SELECTORS.checkboxOption));

        for (const cb of checkboxes) {
          const rawVal = (cb.getAttribute('data-value') || cb.getAttribute('aria-label') || cb.textContent || '').trim();
          const normVal = normalizeText(rawVal);
          const shouldCheck = targetNorms.some((t) => t === normVal || normVal.includes(t) || t.includes(normVal));
          const isChecked = cb.getAttribute('aria-checked') === 'true';

          if (shouldCheck !== isChecked) {
            dispatchClickSequence(cb);
            await sleep(50);
          }
        }

        return { question_id: question.id, status: 'filled' };
      }

      case 'dropdown': {
        const targetRaw = String(answer.value).trim();
        const targetNorm = normalizeText(targetRaw);

        // 1. Soporte para elemento <select> nativo si existe
        const selectEl = item.querySelector<HTMLSelectElement>('select');
        if (selectEl) {
          const opt = Array.from(selectEl.options).find((o) => {
            const oText = normalizeText(o.textContent || '');
            const oVal = normalizeText(o.value || '');
            return oText === targetNorm || oVal === targetNorm || oText.includes(targetNorm) || targetNorm.includes(oText);
          });
          if (opt) {
            selectEl.value = opt.value;
            selectEl.dispatchEvent(new Event('input', { bubbles: true }));
            selectEl.dispatchEvent(new Event('change', { bubbles: true }));
            return { question_id: question.id, status: 'filled' };
          }
        }

        // 2. Soporte para dropdown de Google Forms (Wiz/Material)
        const listbox = item.querySelector<HTMLElement>(SELECTORS.dropdownListbox);
        if (!listbox) return { question_id: question.id, status: 'failed', message: 'Desplegable no encontrado' };

        // Abrir el listbox con secuencia completa de eventos
        listbox.focus();
        dispatchClickSequence(listbox);
        await sleep(250); // Tiempo necesario para que Google Forms termine la animación de despliegue

        // Esperar dinámicamente a que el popup monte las opciones
        let candidateOptions: HTMLElement[] = [];
        const startWait = Date.now();
        while (Date.now() - startWait < 1000) {
          // Priorizar el contenedor emergente visible
          const popups = Array.from(document.querySelectorAll<HTMLElement>(
            '.exportSelectPopup, .quantumWizMenuPaperselectPopup, div[role="listbox"].OA0qNb'
          ));
          const visiblePopup = popups.find((p) => {
            try {
              return p.offsetParent !== null || p.offsetHeight > 0;
            } catch {
              return false;
            }
          });

          let found: HTMLElement[] = [];
          if (visiblePopup) {
            found = Array.from(visiblePopup.querySelectorAll<HTMLElement>('[role="option"], .exportOption'));
          }
          if (found.length === 0) {
            found = Array.from(item.querySelectorAll<HTMLElement>(SELECTORS.dropdownOption));
          }
          if (found.length === 0) {
            found = Array.from(document.querySelectorAll<HTMLElement>(SELECTORS.dropdownOption));
          }

          const validFound = found.filter((el) => {
            const t = (el.getAttribute('data-value') || el.textContent || '').trim().toLowerCase();
            return t && t !== 'elegir' && t !== 'choose' && t !== 'elige';
          });
          if (validFound.length > 0) {
            candidateOptions = validFound;
            break;
          }
          await sleep(60);
        }

        let targetOption: HTMLElement | null = null;
        // Nivel 1: coincidencia exacta
        for (const opt of candidateOptions) {
          const val = (opt.getAttribute('data-value') || opt.textContent || '').trim().toLowerCase();
          if (val === targetRaw.toLowerCase()) {
            targetOption = opt;
            break;
          }
        }

        // Nivel 2: coincidencia normalizada
        if (!targetOption) {
          for (const opt of candidateOptions) {
            const val = normalizeText(opt.getAttribute('data-value') || opt.textContent || '');
            if (val === targetNorm) {
              targetOption = opt;
              break;
            }
          }
        }

        // Nivel 3: coincidencia de contención
        if (!targetOption) {
          for (const opt of candidateOptions) {
            const val = normalizeText(opt.getAttribute('data-value') || opt.textContent || '');
            if (val.includes(targetNorm) || targetNorm.includes(val)) {
              targetOption = opt;
              break;
            }
          }
        }

        // Nivel 4: coincidencia por palabras clave / overlap
        if (!targetOption) {
          const targetWords = targetNorm.split(/[\s,.-]+/).filter((w) => w.length >= 3);
          let bestScore = 0;
          for (const opt of candidateOptions) {
            const optNorm = normalizeText(opt.getAttribute('data-value') || opt.textContent || '');
            let score = 0;
            for (const word of targetWords) {
              if (optNorm.includes(word)) score++;
            }
            if (score > bestScore && score >= 1) {
              bestScore = score;
              targetOption = opt;
            }
          }
        }

        if (targetOption) {
          try {
            targetOption.scrollIntoView?.({ behavior: 'auto', block: 'nearest' });
          } catch {}
          await sleep(40);
          dispatchClickSequence(targetOption);

          // Disparar Enter para confirmar en componentes Wiz
          try {
            targetOption.focus();
            targetOption.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
            targetOption.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
          } catch {}

          await sleep(100);
          // Asegurar que el menú flotante se cierre
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
          return { question_id: question.id, status: 'filled' };
        } else {
          // Si no hubo coincidencia, cerrar el menú con Escape para no dejarlo abierto
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
          try {
            (document.activeElement as HTMLElement)?.blur();
          } catch {}
          return { question_id: question.id, status: 'failed', message: `Opción "${answer.value}" no encontrada en desplegable` };
        }
      }

      case 'date': {
        const input = item.querySelector<HTMLInputElement>(SELECTORS.dateInput) || item.querySelector<HTMLInputElement>(SELECTORS.textInput);
        if (!input) return { question_id: question.id, status: 'failed', message: 'Input de fecha no encontrado' };
        setNativeValue(input, String(answer.value));
        await sleep(60);
        return { question_id: question.id, status: 'filled' };
      }

      case 'time': {
        const input = item.querySelector<HTMLInputElement>(SELECTORS.timeInput) || item.querySelector<HTMLInputElement>(SELECTORS.textInput);
        if (!input) return { question_id: question.id, status: 'failed', message: 'Input de hora no encontrado' };
        setNativeValue(input, String(answer.value));
        await sleep(60);
        return { question_id: question.id, status: 'filled' };
      }

      case 'grid_single':
      case 'grid_multi': {
        if (typeof answer.value !== 'object' || Array.isArray(answer.value)) {
          return { question_id: question.id, status: 'failed', message: 'Formato de cuadrícula inválido' };
        }
        const gridMap = answer.value as Record<string, string | string[]>;
        const rows = Array.from(item.querySelectorAll(SELECTORS.gridRow));

        for (const row of rows) {
          const rowLabel = (row.getAttribute('aria-label') || row.querySelector(SELECTORS.gridRowHeader)?.textContent || '').trim().toLowerCase();
          const targetCol = Object.entries(gridMap).find(([k]) => k.trim().toLowerCase() === rowLabel)?.[1];

          if (targetCol) {
            const cols = Array.isArray(targetCol) ? targetCol : [targetCol];
            const lowerCols = cols.map((c) => c.trim().toLowerCase());
            const clickable = Array.from(row.querySelectorAll<HTMLElement>(`${SELECTORS.radioOption}, ${SELECTORS.checkboxOption}`));

            for (const elem of clickable) {
              const val = (elem.getAttribute('data-value') || elem.getAttribute('aria-label') || elem.textContent || '').trim().toLowerCase();
              if (lowerCols.includes(val) && elem.getAttribute('aria-checked') !== 'true') {
                elem.click();
                await sleep(50);
              }
            }
          }
        }
        return { question_id: question.id, status: 'filled' };
      }

      case 'file_upload':
      case 'unknown':
      default:
        return { question_id: question.id, status: 'skipped', message: 'Tipo no soportado' };
    }
  } catch (err) {
    return {
      question_id: question.id,
      status: 'failed',
      message: err instanceof Error ? err.message : 'Error desconocido al rellenar',
    };
  }
}
