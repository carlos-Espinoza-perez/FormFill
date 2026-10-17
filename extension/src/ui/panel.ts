import { parseForm } from '../forms/parser';
import { fillQuestion } from '../forms/filler';
import { SELECTORS } from '../forms/selectors';
import { sendToBackground } from '../api';
import { getSettings, saveSettings } from '../storage';
import type { Answer, AnswerResponse, FillResult, FolderSummary, Question } from '../forms/types';

export type PanelState = 'idle' | 'loading' | 'done' | 'error';
type FeedbackState = 'idle' | 'loading' | 'success' | 'error';

export class FormFillPanel {
  private container: HTMLElement;
  private shadow: ShadowRoot;
  private state: PanelState = 'idle';
  private feedback: FeedbackState = 'idle';
  private errorMessage = '';
  private folders: FolderSummary[] = [];
  private selectedFolderId = '';
  private questions: Question[] = [];
  private fillResults: FillResult[] = [];
  private isOpen = false;
  private observer: MutationObserver | null = null;
  private isAuthenticated = false;
  private userEmail = '';
  private isLoggingIn = false;
  private loginError = '';
  private pressTimer: any = null;
  private isLongPress = false;

  constructor() {
    this.container = document.createElement('div');
    this.container.id = 'formfill-ai-root';
    this.shadow = this.container.attachShadow({ mode: 'open' });
    document.body.appendChild(this.container);

    this.init();
  }

  private async init() {
    this.render();
    this.setupSectionObserver();
    this.setupKeyboardShortcuts();
    await this.loadInitialSettings();
  }

  private setupSectionObserver() {
    this.observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === 'childList' && m.addedNodes.length > 0) {
          if (this.state === 'done') {
            const currentHeadings = document.querySelectorAll(SELECTORS.heading);
            if (currentHeadings.length > 0 && this.questions.length > 0) {
              const firstTitle = (currentHeadings[0].textContent || '').trim();
              if (!this.questions.some((q) => q.title.includes(firstTitle) || firstTitle.includes(q.title))) {
                this.state = 'idle';
                this.feedback = 'idle';
                this.questions = [];
                this.render();
              }
            }
          }
        }
      }
    });

    this.observer.observe(document.body, { childList: true, subtree: true });
  }

  private setupKeyboardShortcuts() {
    // 1. Escuchar atajos directamente en la ventana (Alt+A o Alt+F para rellenar, Alt+Shift+A para carpetas)
    window.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
        if (e.altKey && !e.ctrlKey && !e.metaKey) {
          const isKeyA = e.code === 'KeyA' || e.key === 'a' || e.key === 'A';
          const isKeyF = e.code === 'KeyF' || e.key === 'f' || e.key === 'F';

          if (isKeyA || isKeyF) {
            e.preventDefault();
            e.stopPropagation();

            if (e.shiftKey) {
              // Alt + Shift + A: abrir selector de carpetas
              this.toggleOpen();
            } else {
              // Alt + A o Alt + F: autocompletar en segundo plano
              if (!this.isAuthenticated) {
                this.isOpen = true;
                this.render();
              } else {
                this.handleStealthAnalyzeAndFill();
              }
            }
          }
        }
      },
      true
    );

    // 2. Escuchar comandos globales del navegador (browser.commands)
    try {
      const runtime = (typeof chrome !== 'undefined' ? chrome.runtime : (typeof browser !== 'undefined' ? browser.runtime : null));
      if (runtime && runtime.onMessage) {
        runtime.onMessage.addListener((msg: any) => {
          if (msg && msg.type === 'COMMAND') {
            if (msg.command === 'stealth_fill') {
              if (!this.isAuthenticated) {
                this.isOpen = true;
                this.render();
              } else {
                this.handleStealthAnalyzeAndFill();
              }
            } else if (msg.command === 'toggle_folder_menu') {
              this.toggleOpen();
            }
          }
        });
      }
    } catch (err) {
      console.warn('[FormFill AI] Error registrando comando de teclado:', err);
    }
  }

  private async loadInitialSettings() {
    try {
      const settings = await getSettings();
      this.userEmail = settings.userEmail || 'cpespinoza044@gmail.com';
      if (!settings.apiToken) {
        this.isAuthenticated = false;
        this.render();
        return;
      }
      this.isAuthenticated = true;
      const folders = await sendToBackground<FolderSummary[]>({ type: 'GET_FOLDERS' });
      this.folders = folders || [];
      if (settings.defaultFolderId && this.folders.some((f) => f.id === settings.defaultFolderId)) {
        this.selectedFolderId = settings.defaultFolderId;
      } else if (this.folders.length > 0) {
        this.selectedFolderId = this.folders[0].id;
      }
      this.render();
    } catch (err) {
      console.warn('[FormFill Panel] Error cargando settings:', err);
      this.isAuthenticated = false;
      this.render();
    }
  }

  private async handleLogin(email: string, pass: string) {
    if (!email || !pass) {
      this.loginError = 'Por favor ingresa tu correo y contraseña.';
      this.render();
      return;
    }
    this.isLoggingIn = true;
    this.loginError = '';
    this.render();

    try {
      const res = await sendToBackground<{ email: string; folders: FolderSummary[]; selectedFolderId?: string }>({
        type: 'LOGIN',
        payload: { email: email.trim(), password: pass },
      });
      this.isAuthenticated = true;
      this.userEmail = res.email;
      this.folders = res.folders || [];
      this.selectedFolderId = res.selectedFolderId || (this.folders[0]?.id || '');
      this.state = 'idle';
      this.isOpen = false;
    } catch (err: unknown) {
      this.loginError = err instanceof Error ? err.message : 'Error al iniciar sesión.';
    } finally {
      this.isLoggingIn = false;
      this.render();
    }
  }

  private async handleLogout() {
    try {
      await sendToBackground({ type: 'LOGOUT' });
    } catch {
      // ignore
    }
    this.isAuthenticated = false;
    this.folders = [];
    this.selectedFolderId = '';
    this.state = 'idle';
    this.isOpen = false;
    this.render();
  }

  private toggleOpen() {
    this.isOpen = !this.isOpen;
    this.render();
  }

  /**
   * Clic directo: Analiza el formulario de inmediato en segundo plano
   * mostrando únicamente el loading spinner en el botón flotante.
   */
  private async handleStealthAnalyzeAndFill() {
    if (this.feedback === 'loading') return;

    this.isOpen = false; // Mantener pantalla 100% limpia sin ventanas
    this.feedback = 'loading';
    this.state = 'loading';
    this.render();

    try {
      this.questions = parseForm(document);
      if (this.questions.length === 0) {
        throw new Error('No se encontraron preguntas en la vista actual.');
      }

      const formTitleEl = document.querySelector('div[role="heading"][aria-level="1"], .freebirdFormviewerViewHeaderTitle');
      const formTitle = (formTitleEl?.textContent || document.title || 'Formulario').trim();

      const settings = await getSettings();
      if (!settings.apiToken) {
        this.isAuthenticated = false;
        this.isOpen = true; // Si no tiene sesión, abrir modal de login
        throw new Error('Inicia sesión para autocompletar.');
      }

      if (!this.selectedFolderId) {
        this.isOpen = true;
        throw new Error('Por favor selecciona un grupo de archivos.');
      }

      const response = await sendToBackground<AnswerResponse>({
        type: 'GET_ANSWER',
        payload: {
          folder_id: this.selectedFolderId,
          form_title: formTitle,
          questions: this.questions,
        },
      });

      // Rellenar automáticamente los campos
      const items = Array.from(document.querySelectorAll(SELECTORS.itemContainer));
      this.fillResults = [];

      for (const q of this.questions) {
        const ans = response.answers.find((a) => a.question_id === q.id);
        if (!ans || ans.value === null || ans.value === undefined) continue;

        const domItem = items.find((el) => {
          const heading = el.querySelector(SELECTORS.heading);
          return heading && (heading.textContent || '').includes(q.title);
        });

        if (domItem) {
          const res = await fillQuestion(domItem, q, ans);
          this.fillResults.push(res);
        }
      }

      this.feedback = 'success';
      this.state = 'done';
      this.render();

      setTimeout(() => {
        if (this.feedback === 'success') {
          this.feedback = 'idle';
          this.state = 'idle';
          this.render();
        }
      }, 2500);
    } catch (err: unknown) {
      console.error('[FormFill AI] Error al analizar:', err);
      this.feedback = 'error';
      this.state = 'error';
      this.errorMessage = err instanceof Error ? err.message : 'Error al analizar';
      this.render();

      setTimeout(() => {
        if (this.feedback === 'error') {
          this.feedback = 'idle';
          this.state = 'idle';
          this.render();
        }
      }, 3000);
    }
  }

  private async selectFolder(folderId: string) {
    this.selectedFolderId = folderId;
    try {
      await saveSettings({ defaultFolderId: folderId });
    } catch {}
    this.render();
    setTimeout(() => {
      this.isOpen = false;
      this.render();
    }, 220);
  }

  private openOptions() {
    sendToBackground({ type: 'OPEN_OPTIONS' });
  }

  private render() {
    const styles = `
      :host {
        all: initial;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        color: #1e293b;
        font-size: 14px;
        line-height: 1.4;
        z-index: 2147483647;
      }
      .fab {
        position: fixed;
        bottom: 16px;
        right: 16px;
        width: 36px;
        height: 36px;
        border-radius: 18px;
        background: rgba(30, 41, 59, 0.45);
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
        border: 1px solid rgba(255, 255, 255, 0.18);
        box-shadow: 0 2px 10px rgba(0, 0, 0, 0.2);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        opacity: 0.42;
        transition: opacity 0.2s ease, transform 0.15s ease, background 0.2s ease;
        z-index: 2147483647;
        padding: 0;
        user-select: none;
        -webkit-user-select: none;
        touch-action: manipulation;
      }
      .fab:hover, .fab:active, .fab.active {
        opacity: 0.92;
        transform: scale(1.08);
      }
      .fab.loading {
        opacity: 0.85;
        background: rgba(15, 23, 42, 0.75);
      }
      .fab.success {
        opacity: 0.9;
        background: rgba(22, 101, 52, 0.8);
      }
      .fab.error {
        opacity: 0.9;
        background: rgba(185, 28, 28, 0.8);
      }
      .fab-icon {
        font-size: 13px;
        color: rgba(255, 255, 255, 0.9);
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .ff-spinner {
        width: 16px;
        height: 16px;
        border: 2px solid rgba(255, 255, 255, 0.25);
        border-top-color: #38bdf8;
        border-radius: 50%;
        animation: ff-spin 0.75s linear infinite;
      }
      @keyframes ff-spin {
        to { transform: rotate(360deg); }
      }
      @media (min-width: 640px) {
        .fab {
          bottom: 10px;
          right: 10px;
          width: 18px;
          height: 18px;
          border-radius: 9px;
          background: rgba(30, 41, 59, 0.28);
          border: 1px solid rgba(255, 255, 255, 0.12);
          box-shadow: none;
          opacity: 0.22;
        }
        .fab:hover, .fab.active {
          opacity: 0.9;
          transform: scale(1.15);
        }
        .fab-icon {
          font-size: 8px;
          opacity: 0.7;
        }
        .ff-spinner {
          width: 10px;
          height: 10px;
          border-width: 1.5px;
        }
        .popover {
          bottom: 34px;
          right: 10px;
        }
      }
      .popover-overlay {
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        background: rgba(0, 0, 0, 0.25);
        z-index: 2147483645;
      }
      .popover {
        position: fixed;
        bottom: 60px;
        right: 16px;
        width: 275px;
        max-width: calc(100vw - 32px);
        background: rgba(15, 23, 42, 0.95);
        backdrop-filter: blur(14px);
        -webkit-backdrop-filter: blur(14px);
        border: 1px solid rgba(255, 255, 255, 0.15);
        border-radius: 14px;
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
        color: #f8fafc;
        padding: 12px;
        z-index: 2147483646;
        box-sizing: border-box;
        animation: ff-fade-in 0.15s ease-out;
      }
      @keyframes ff-fade-in {
        from { opacity: 0; transform: translateY(6px); }
        to { opacity: 1; transform: translateY(0); }
      }
      .popover-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding-bottom: 8px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.1);
        margin-bottom: 8px;
      }
      .popover-title {
        font-weight: 600;
        font-size: 13px;
        color: #f8fafc;
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .close-btn {
        background: none;
        border: none;
        color: rgba(255, 255, 255, 0.6);
        font-size: 16px;
        cursor: pointer;
        padding: 2px 6px;
        line-height: 1;
      }
      .close-btn:hover {
        color: #ffffff;
      }
      .folder-list {
        max-height: 220px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 5px;
      }
      .folder-item {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 10px;
        border-radius: 8px;
        background: rgba(255, 255, 255, 0.05);
        cursor: pointer;
        transition: background 0.15s ease, border 0.15s ease;
        border: 1px solid transparent;
      }
      .folder-item:hover, .folder-item:active {
        background: rgba(255, 255, 255, 0.12);
      }
      .folder-item.selected {
        background: rgba(56, 189, 248, 0.18);
        border: 1px solid rgba(56, 189, 248, 0.45);
      }
      .folder-radio {
        font-size: 13px;
        color: #38bdf8;
      }
      .folder-info {
        flex: 1;
        overflow: hidden;
      }
      .folder-name {
        font-size: 12px;
        font-weight: 600;
        color: #ffffff;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .folder-meta {
        font-size: 10px;
        color: rgba(255, 255, 255, 0.6);
      }
      .popover-footer {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding-top: 8px;
        border-top: 1px solid rgba(255, 255, 255, 0.1);
        margin-top: 8px;
        font-size: 11px;
      }
      .user-chip {
        color: rgba(255, 255, 255, 0.6);
        max-width: 170px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .btn-logout {
        background: none;
        border: none;
        color: #f87171;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
        padding: 2px 4px;
      }
      .edit-input {
        width: 100%;
        min-height: 36px;
        padding: 6px 10px;
        background: rgba(255, 255, 255, 0.08);
        border: 1px solid rgba(255, 255, 255, 0.2);
        border-radius: 6px;
        color: #ffffff;
        margin-top: 4px;
        box-sizing: border-box;
        font-size: 13px;
      }
      .btn {
        width: 100%;
        min-height: 38px;
        border-radius: 8px;
        font-weight: 600;
        border: none;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        margin-top: 10px;
        font-size: 13px;
      }
      .btn-primary { background: #2563eb; color: #ffffff; }
    `;

    // Botón flotante
    let fabContent = `<span class="fab-icon">⚡</span>`;
    let fabClass = 'fab';

    if (this.feedback === 'loading') {
      fabContent = `<div class="ff-spinner"></div>`;
      fabClass = 'fab loading';
    } else if (this.feedback === 'success') {
      fabContent = `<span class="fab-icon" style="color: #4ade80;">✓</span>`;
      fabClass = 'fab success';
    } else if (this.feedback === 'error') {
      fabContent = `<span class="fab-icon" style="color: #fca5a5;">!</span>`;
      fabClass = 'fab error';
    }

    // Contenido del popover
    let popoverContent = '';

    if (!this.isAuthenticated) {
      popoverContent = `
        <div class="popover-header">
          <div class="popover-title">Iniciar sesión</div>
          <button class="close-btn" id="ff-close">✕</button>
        </div>
        ${
          this.loginError
            ? `<div style="background: rgba(239, 68, 68, 0.2); border: 1px solid #ef4444; border-radius: 6px; padding: 6px 8px; margin-bottom: 8px; font-size: 11px; color: #fca5a5;">${this.loginError}</div>`
            : ''
        }
        <div style="margin-bottom: 8px;">
          <label style="font-size: 10px; font-weight: 700; color: rgba(255,255,255,0.7); text-transform: uppercase;">Correo</label>
          <input type="email" id="ff-input-email" class="edit-input" value="${this.userEmail || 'cpespinoza044@gmail.com'}" placeholder="tu@correo.com" />
        </div>
        <div style="margin-bottom: 10px;">
          <label style="font-size: 10px; font-weight: 700; color: rgba(255,255,255,0.7); text-transform: uppercase;">Contraseña</label>
          <input type="password" id="ff-input-password" class="edit-input" placeholder="••••••••" />
        </div>
        <button id="ff-btn-do-login" class="btn btn-primary" ${this.isLoggingIn ? 'disabled' : ''}>
          ${this.isLoggingIn ? 'Verificando...' : 'Iniciar sesión'}
        </button>
      `;
    } else {
      popoverContent = `
        <div class="popover-header">
          <div class="popover-title">
            <span>📁</span>
            <span>Grupo de archivos</span>
          </div>
          <button class="close-btn" id="ff-close">✕</button>
        </div>
        <div class="folder-list">
          ${
            this.folders.length > 0
              ? this.folders
                  .map(
                    (f) => `
              <div class="folder-item ${f.id === this.selectedFolderId ? 'selected' : ''}" data-id="${f.id}">
                <span class="folder-radio">${f.id === this.selectedFolderId ? '●' : '○'}</span>
                <div class="folder-info">
                  <div class="folder-name">${f.name}</div>
                  <div class="folder-meta">${f.ready_documents} documentos listos</div>
                </div>
              </div>
            `
                  )
                  .join('')
              : '<div style="font-size: 12px; color: rgba(255,255,255,0.6); padding: 8px 0; text-align: center;">No hay carpetas con documentos listos</div>'
          }
        </div>
        <div class="popover-footer">
          <span class="user-chip" title="${this.userEmail}">👤 ${this.userEmail}</span>
          <button id="ff-btn-logout" class="btn-logout">Cerrar sesión</button>
        </div>
      `;
    }

    this.shadow.innerHTML = `
      <style>${styles}</style>
      <button class="${fabClass}" id="ff-fab" title="Alt+A: Autocompletar | Alt+Shift+A: Grupo de archivos | Mantén presionado: Menú">
        ${fabContent}
      </button>
      ${
        this.isOpen
          ? `
        <div class="popover-overlay" id="ff-overlay"></div>
        <div class="popover" id="ff-popover">
          ${popoverContent}
        </div>
      `
          : ''
      }
    `;

    // Listener para el botón flotante con Long-Press
    const fab = this.shadow.querySelector('#ff-fab');

    if (fab) {
      let startX = 0;
      let startY = 0;
      let isPressing = false;

      // Prevenir contextmenu en móvil/desktop
      fab.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
      });

      fab.addEventListener('pointerdown', (e: PointerEvent) => {
        startX = e.clientX;
        startY = e.clientY;
        this.isLongPress = false;
        isPressing = true;

        this.pressTimer = setTimeout(() => {
          if (!isPressing) return;
          this.isLongPress = true;
          try {
            if (typeof navigator !== 'undefined' && navigator.vibrate) {
              navigator.vibrate(35);
            }
          } catch {}
          this.isOpen = true; // Abrir selector de grupo de archivos
          this.render();
        }, 380);
      });

      const cancelPress = (e: PointerEvent) => {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) > 10) {
          if (this.pressTimer) {
            clearTimeout(this.pressTimer);
            this.pressTimer = null;
          }
          isPressing = false;
        }
      };

      fab.addEventListener('pointermove', cancelPress);

      fab.addEventListener('pointerup', () => {
        isPressing = false;
        if (this.pressTimer) {
          clearTimeout(this.pressTimer);
          this.pressTimer = null;
        }
      });

      fab.addEventListener('pointercancel', () => {
        isPressing = false;
        if (this.pressTimer) {
          clearTimeout(this.pressTimer);
          this.pressTimer = null;
        }
      });

      fab.addEventListener('click', (e) => {
        if (this.isLongPress) {
          e.preventDefault();
          e.stopPropagation();
          this.isLongPress = false;
          return;
        }

        // Clic rápido: analiza de inmediato
        if (!this.isAuthenticated) {
          this.isOpen = true;
          this.render();
        } else {
          this.handleStealthAnalyzeAndFill();
        }
      });
    }

    // Eventos del popover
    const closeBtn = this.shadow.querySelector('#ff-close');
    closeBtn?.addEventListener('click', () => this.toggleOpen());

    const overlay = this.shadow.querySelector('#ff-overlay');
    overlay?.addEventListener('click', () => this.toggleOpen());

    // Clic en items de carpeta
    const folderItems = Array.from(this.shadow.querySelectorAll<HTMLElement>('.folder-item'));
    folderItems.forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.dataset.id;
        if (id) this.selectFolder(id);
      });
    });

    // Login listeners
    const doLoginBtn = this.shadow.querySelector('#ff-btn-do-login');
    doLoginBtn?.addEventListener('click', () => {
      const emailInput = this.shadow.querySelector<HTMLInputElement>('#ff-input-email');
      const passInput = this.shadow.querySelector<HTMLInputElement>('#ff-input-password');
      this.handleLogin(emailInput?.value || '', passInput?.value || '');
    });

    const passInput = this.shadow.querySelector<HTMLInputElement>('#ff-input-password');
    passInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const emailInput = this.shadow.querySelector<HTMLInputElement>('#ff-input-email');
        this.handleLogin(emailInput?.value || '', passInput.value);
      }
    });

    const logoutBtn = this.shadow.querySelector('#ff-btn-logout');
    logoutBtn?.addEventListener('click', () => this.handleLogout());
  }
}
