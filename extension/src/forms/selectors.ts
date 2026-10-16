/**
 * Todos los selectores del DOM de Google Forms centralizados.
 * Ni parser.ts ni filler.ts deben contener selectores en duro.
 */
export const SELECTORS = {
  // Contenedor principal de preguntas en Google Forms
  itemContainer: 'div[role="listitem"]',

  // Encabezado / Título de la pregunta
  heading: 'div[role="heading"]',

  // Descripción de la pregunta
  description: '[id$="_desc"], .z3HNkc',

  // Indicador de campo obligatorio
  requiredAsterisk: '[aria-label*="obligatori" i], [aria-label*="requerid" i], [aria-label*="required" i], .vVVJbe',

  // Tipos de entrada de texto
  textInput: 'input[type="text"]:not([role="combobox"])',
  textArea: 'textarea',

  // Grupos y opciones de radio (Opción múltiple / Escala lineal)
  radioGroup: 'div[role="radiogroup"]',
  radioOption: 'div[role="radio"]',

  // Casillas de verificación
  checkboxOption: 'div[role="checkbox"]',

  // Desplegable (Listbox / Select)
  dropdownListbox: 'div[role="listbox"], [aria-haspopup="listbox"], .quantumWizMenuPaperselectEl, div[jsname="W85ice"], select',
  dropdownOption: 'div[role="option"], .quantumWizMenuPaperselectOption, .OA0qNb [role="option"], .exportSelectPopup div[role="option"], option',

  // Fecha y hora
  dateInput: 'input[type="date"]',
  timeInput: 'input[type="time"]',

  // Cuadrícula (Grid)
  gridRow: 'div[role="radiogroup"], tr',
  gridColumnHeader: '[role="columnheader"]',
  gridRowHeader: '[role="rowheader"]',

  // Subida de archivos (no soportado en v1)
  fileUpload: 'input[type="file"], [data-drop-zone="true"], a[href*="drive.google.com"]',

  // Botones prohibidos (Enviar, Siguiente, Atrás, Borrar) para salvaguarda
  forbiddenButtons: [
    'div[role="button"][jsname]',
    'button[type="submit"]',
    'span:has-text("Enviar")',
    'span:has-text("Submit")',
    'span:has-text("Siguiente")',
    'span:has-text("Next")',
    'span:has-text("Atrás")',
    'span:has-text("Back")',
    'span:has-text("Borrar formulario")',
    'span:has-text("Clear form")',
  ],
} as const;
