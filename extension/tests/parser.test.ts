import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseForm } from '../src/forms/parser';
import { fillQuestion } from '../src/forms/filler';
import { SELECTORS } from '../src/forms/selectors';
import type { Answer, Question } from '../src/forms/types';

describe('Google Forms Parser y Filler (Fixture Sintético)', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    const fixtureHtml = readFileSync(resolve(__dirname, 'fixtures/synthetic_form.html'), 'utf-8');
    document.body.innerHTML = fixtureHtml;
    container = document.getElementById('test-form') as HTMLDivElement;
  });

  it('debe parsear correctamente todos los tipos de pregunta soportados y no soportados', () => {
    const questions = parseForm(container);
    expect(questions.length).toBe(10);

    // Q1: Short text
    const q1 = questions[0];
    expect(q1.type).toBe('short_text');
    expect(q1.title).toBe('Nombre completo');
    expect(q1.required).toBe(true);
    expect(q1.description).toBe('Ingresa tu nombre y apellido');

    // Q2: Paragraph
    const q2 = questions[1];
    expect(q2.type).toBe('paragraph');
    expect(q2.title).toBe('Resumen profesional');
    expect(q2.required).toBe(false);

    // Q3: Multiple choice
    const q3 = questions[2];
    expect(q3.type).toBe('multiple_choice');
    expect(q3.options).toContain('Licenciatura');
    expect(q3.options).toContain('Maestría');
    expect(q3.has_other_option).toBe(true);

    // Q4: Linear scale
    const q4 = questions[3];
    expect(q4.type).toBe('linear_scale');
    expect(q4.scale?.min).toBe(1);
    expect(q4.scale?.max).toBe(5);

    // Q5: Checkboxes
    const q5 = questions[4];
    expect(q5.type).toBe('checkboxes');
    expect(q5.options).toEqual(['Python', 'TypeScript', 'Rust']);

    // Q6: Dropdown
    const q6 = questions[5];
    expect(q6.type).toBe('dropdown');
    expect(q6.options).toEqual(['México', 'España', 'Argentina']);

    // Q7: Date
    const q7 = questions[6];
    expect(q7.type).toBe('date');

    // Q8: Time
    const q8 = questions[7];
    expect(q8.type).toBe('time');

    // Q9: Grid single
    const q9 = questions[8];
    expect(q9.type).toBe('grid_single');
    expect(q9.grid?.rows).toContain('Frontend');
    expect(q9.grid?.rows).toContain('Backend');

    // Q10: File upload (no soportado)
    const q10 = questions[9];
    expect(q10.type).toBe('file_upload');
  });

  it('debe rellenar campos de texto y despachar eventos correspondientes', async () => {
    const item = document.getElementById('item-short-text')!;
    const input = item.querySelector('input')!;

    const inputSpy = vi.fn();
    const changeSpy = vi.fn();
    input.addEventListener('input', inputSpy);
    input.addEventListener('change', changeSpy);

    const question: Question = {
      id: 'q_0_text',
      type: 'short_text',
      title: 'Nombre completo',
      required: true,
    };
    const answer: Answer = {
      question_id: 'q_0_text',
      value: 'Juan Pérez',
      confidence: 0.95,
      sources: [{ document: 'Doc1.pdf', label: 'Pág 1' }],
    };

    const res = await fillQuestion(item, question, answer);
    expect(res.status).toBe('filled');
    expect(input.value).toBe('Juan Pérez');
    expect(inputSpy).toHaveBeenCalled();
    expect(changeSpy).toHaveBeenCalled();
  });

  it('debe seleccionar opción en radio group y actualizar estado aria-checked', async () => {
    const item = document.getElementById('item-multiple-choice')!;
    const radios = item.querySelectorAll<HTMLElement>(SELECTORS.radioOption);

    // Mock click behavior para jsdom
    radios.forEach((r) => {
      r.addEventListener('click', () => {
        radios.forEach((other) => other.setAttribute('aria-checked', 'false'));
        r.setAttribute('aria-checked', 'true');
      });
    });

    const question: Question = {
      id: 'q_2_choice',
      type: 'multiple_choice',
      title: 'Nivel de estudios',
      required: true,
      options: ['Licenciatura', 'Maestría', 'Doctorado'],
    };
    const answer: Answer = {
      question_id: 'q_2_choice',
      value: 'Maestría',
      confidence: 0.9,
      sources: [],
    };

    const res = await fillQuestion(item, question, answer);
    expect(res.status).toBe('filled');
    const maestriaRadio = Array.from(radios).find((r) => r.getAttribute('data-value') === 'Maestría');
    expect(maestriaRadio?.getAttribute('aria-checked')).toBe('true');
  });

  it('debe seleccionar opciones múltiples en casillas (checkboxes)', async () => {
    const item = document.getElementById('item-checkboxes')!;
    const checkboxes = item.querySelectorAll<HTMLElement>(SELECTORS.checkboxOption);

    checkboxes.forEach((cb) => {
      cb.addEventListener('click', () => {
        const current = cb.getAttribute('aria-checked') === 'true';
        cb.setAttribute('aria-checked', String(!current));
      });
    });

    const question: Question = {
      id: 'q_4_chk',
      type: 'checkboxes',
      title: 'Lenguajes de programación conocidos',
      required: false,
      options: ['Python', 'TypeScript', 'Rust'],
    };
    const answer: Answer = {
      question_id: 'q_4_chk',
      value: ['Python', 'Rust'],
      confidence: 0.88,
      sources: [],
    };

    const res = await fillQuestion(item, question, answer);
    expect(res.status).toBe('filled');

    const pythonCb = Array.from(checkboxes).find((c) => c.getAttribute('data-value') === 'Python');
    const tsCb = Array.from(checkboxes).find((c) => c.getAttribute('data-value') === 'TypeScript');
    const rustCb = Array.from(checkboxes).find((c) => c.getAttribute('data-value') === 'Rust');

    expect(pythonCb?.getAttribute('aria-checked')).toBe('true');
    expect(tsCb?.getAttribute('aria-checked')).toBe('false');
    expect(rustCb?.getAttribute('aria-checked')).toBe('true');
  });

  it('debe seleccionar opción en desplegable (dropdown)', async () => {
    const item = document.getElementById('item-dropdown')!;
    const question: Question = {
      id: 'q_5_dropdown',
      type: 'dropdown',
      title: 'País de residencia',
      required: false,
      options: ['México', 'España', 'Argentina'],
    };
    const answer: Answer = {
      question_id: 'q_5_dropdown',
      value: 'España',
      confidence: 0.95,
      sources: [],
    };

    const res = await fillQuestion(item, question, answer);
    expect(res.status).toBe('filled');
  });

  it('NUNCA debe interactuar ni hacer clic en los botones de enviar, siguiente o atras', async () => {
    const submitBtn = document.getElementById('btn-submit')!;
    const nextBtn = document.getElementById('btn-next')!;
    const backBtn = document.getElementById('btn-back')!;
    const clearBtn = document.getElementById('btn-clear')!;

    const submitSpy = vi.fn();
    const nextSpy = vi.fn();
    const backSpy = vi.fn();
    const clearSpy = vi.fn();

    submitBtn.addEventListener('click', submitSpy);
    nextBtn.addEventListener('click', nextSpy);
    backBtn.addEventListener('click', backSpy);
    clearBtn.addEventListener('click', clearSpy);

    // Ejecutar fill en todos los items del fixture
    const questions = parseForm(container);
    const items = Array.from(container.querySelectorAll(SELECTORS.itemContainer));

    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      const itemEl = items[i];
      if (itemEl) {
        await fillQuestion(itemEl, q, {
          question_id: q.id,
          value: 'test',
          confidence: 1,
          sources: [],
        });
      }
    }

    expect(submitSpy).not.toHaveBeenCalled();
    expect(nextSpy).not.toHaveBeenCalled();
    expect(backSpy).not.toHaveBeenCalled();
    expect(clearSpy).not.toHaveBeenCalled();
  });
});
