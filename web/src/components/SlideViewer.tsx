import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, FileText, Maximize2, Mic, MicOff, Minimize2, PanelRightClose, PanelRightOpen, Play, Presentation, Square } from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import type { TutorSlide } from '../api';

pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

interface SlideViewerProps {
  filename: string;
  isPdf: boolean;
  pdfUrl: string | null;
  slides: TutorSlide[];
  currentSlide: number;
  onSlideChange: (slide: number) => void;
  loading: boolean;
  wideMode?: boolean;
  onToggleWideMode?: () => void;
  voiceActive?: boolean;
  onToggleVoice?: () => void;
  onExplainClass?: () => void;
  isAssistantSpeaking?: boolean;
  onInterrupt?: () => void;
}

export const SlideViewer: React.FC<SlideViewerProps> = ({
  filename,
  isPdf,
  pdfUrl,
  slides,
  currentSlide,
  onSlideChange,
  loading,
  wideMode = false,
  onToggleWideMode,
  voiceActive = false,
  onToggleVoice,
  onExplainClass,
  isAssistantSpeaking = false,
  onInterrupt,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [pdfNumPages, setPdfNumPages] = useState<number>(0);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const totalSlides = isPdf && pdfNumPages > 0 ? pdfNumPages : slides.length;

  useEffect(() => {
    let cancelled = false;
    if (!isPdf || !pdfUrl) {
      setPdfDoc(null);
      setPdfNumPages(0);
      return;
    }

    setRenderError(null);
    const loadingTask = pdfjsLib.getDocument({ url: pdfUrl });
    loadingTask.promise
      .then((doc) => {
        if (cancelled) return;
        setPdfDoc(doc);
        setPdfNumPages(doc.numPages);
      })
      .catch((err) => {
        if (!cancelled) setRenderError(err?.message || 'Error cargando PDF');
      });

    return () => {
      cancelled = true;
      loadingTask.destroy().catch(() => {});
    };
  }, [isPdf, pdfUrl]);

  const [containerSize, setContainerSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        setContainerSize({ w: Math.floor(width), h: Math.floor(height) });
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [pdfDoc, isPdf]);

  const toggleFullscreen = () => {
    if (!rootRef.current) return;
    if (!document.fullscreenElement) {
      rootRef.current.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (!isPdf || !pdfDoc || !canvasRef.current || !containerRef.current) return;

    const pageNum = Math.max(1, Math.min(currentSlide, pdfDoc.numPages));
    pdfDoc.getPage(pageNum).then((page) => {
      if (cancelled || !canvasRef.current || !containerRef.current) return;
      const availW = Math.max(240, (containerSize.w || containerRef.current.clientWidth) - 16);
      const availH = Math.max(200, (containerSize.h || containerRef.current.clientHeight) - 16);
      const unscaled = page.getViewport({ scale: 1 });
      const fitScale = isFullscreen
        ? Math.min(availW / unscaled.width, availH / unscaled.height)
        : availW / unscaled.width;
      const cssScale = Math.min(4.0, Math.max(0.5, fitScale));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: cssScale * dpr });

      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = `${Math.floor(unscaled.width * cssScale)}px`;
      canvas.style.height = `${Math.floor(unscaled.height * cssScale)}px`;

      page.render({
        canvasContext: ctx,
        viewport,
        canvas,
      });
    });

    return () => {
      cancelled = true;
    };
  }, [isPdf, pdfDoc, currentSlide, wideMode, isFullscreen, containerSize]);

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm h-[600px] flex items-center justify-center text-slate-400 text-sm">
        Cargando presentación...
      </div>
    );
  }

  if (!filename) {
    return (
      <div className="bg-white rounded-2xl border border-dashed border-slate-300 h-[600px] flex flex-col items-center justify-center text-center px-6 text-slate-400 space-y-2">
        <Presentation className="w-10 h-10 text-slate-300" />
        <p className="text-sm font-medium text-slate-500">Selecciona una carpeta y un documento</p>
        <p className="text-xs">Aquí verás tu PDF o presentación sincronizada mientras el Profesor IA la explica.</p>
      </div>
    );
  }

  const activeSlide = slides[Math.max(0, Math.min(currentSlide - 1, slides.length - 1))];
  const rawContent = activeSlide?.content || '';
  const notesMatch = rawContent.match(/\[Notas del orador:\s*([\s\S]*?)\]/);
  const mainText = rawContent.replace(/\[Notas del orador:\s*[\s\S]*?\]/g, '').trim();
  const speakerNotes = notesMatch ? notesMatch[1].trim() : '';

  return (
    <div
      ref={rootRef}
      className={`bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col overflow-hidden ${
        isFullscreen
          ? 'h-screen rounded-none'
          : wideMode
            ? 'h-[65vh] sm:h-[calc(100vh-190px)] min-h-[380px] sm:min-h-[620px]'
            : 'h-[360px] sm:h-[480px] lg:h-[600px]'
      }`}
    >
      <div className="px-3 sm:px-4 py-2 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 max-w-full sm:max-w-[35%]">
          {isPdf ? (
            <FileText className="w-4 h-4 text-rose-600 shrink-0" />
          ) : (
            <Presentation className="w-4 h-4 text-blue-600 shrink-0" />
          )}
          <span className="text-xs sm:text-sm font-semibold text-slate-800 truncate">{filename}</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {onExplainClass && (
            <button
              type="button"
              onClick={onExplainClass}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700"
              title="Explicar la clase desde esta hoja"
            >
              <Play className="w-3 h-3 fill-current" />
              Explicar
            </button>
          )}
          {onToggleVoice && (
            <button
              type="button"
              onClick={onToggleVoice}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-white ${
                voiceActive ? 'bg-rose-600 hover:bg-rose-700' : 'bg-blue-600 hover:bg-blue-700'
              }`}
              title={voiceActive ? 'Apagar micrófono' : 'Activar micrófono'}
            >
              {voiceActive ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              {voiceActive ? 'Apagar micro' : 'Micro'}
            </button>
          )}
          {isAssistantSpeaking && onInterrupt && (
            <button
              type="button"
              onClick={onInterrupt}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium bg-amber-100 text-amber-800 hover:bg-amber-200"
              title="Interrumpir explicación"
            >
              <Square className="w-3 h-3 fill-current" />
            </button>
          )}
          <button
            type="button"
            disabled={currentSlide <= 1}
            onClick={() => onSlideChange(Math.max(1, currentSlide - 1))}
            className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            title="Hoja anterior"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-xs font-medium text-slate-700 px-2">
            {totalSlides > 0 ? `${currentSlide} / ${totalSlides}` : '0 / 0'}
          </span>
          <button
            type="button"
            disabled={currentSlide >= totalSlides}
            onClick={() => onSlideChange(Math.min(totalSlides, currentSlide + 1))}
            className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            title="Hoja siguiente"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          {onToggleWideMode && !isFullscreen && (
            <button
              type="button"
              onClick={onToggleWideMode}
              className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 ml-1"
              title={wideMode ? 'Mostrar panel de voz' : 'Ocultar panel de voz (hoja completa)'}
            >
              {wideMode ? <PanelRightOpen className="w-4 h-4" /> : <PanelRightClose className="w-4 h-4" />}
            </button>
          )}

          <button
            type="button"
            onClick={toggleFullscreen}
            className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
            title={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      <div ref={containerRef} className="flex-1 overflow-y-auto p-3 bg-slate-100 flex flex-col items-center">
        {isPdf && pdfDoc ? (
          <canvas ref={canvasRef} className="rounded-lg shadow-md bg-white max-w-full" />
        ) : renderError ? (
          <div className="text-sm text-rose-600 p-4">{renderError}</div>
        ) : activeSlide ? (
          <div className="w-full max-w-2xl bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-4 my-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-blue-600">
                {activeSlide.label}
              </span>
              <span className="text-xs text-slate-400">
                Hoja {activeSlide.slideNumber} de {slides.length}
              </span>
            </div>
            <div className="text-slate-800 text-sm leading-relaxed whitespace-pre-wrap">
              {mainText || 'Sin texto extraído en esta diapositiva.'}
            </div>
            {speakerNotes && (
              <div className="mt-4 pt-3 border-t border-amber-100 bg-amber-50/70 rounded-lg p-3">
                <p className="text-[11px] font-semibold text-amber-800 uppercase mb-1">Notas del presentador</p>
                <p className="text-xs text-amber-900 whitespace-pre-wrap">{speakerNotes}</p>
              </div>
            )}
          </div>
        ) : (
          <div className="text-sm text-slate-400 my-auto">No hay contenido procesado para este documento.</div>
        )}
      </div>
    </div>
  );
};
