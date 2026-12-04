import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  Headphones,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteOfflineLesson,
  downloadLessonMp3,
  listOfflineLessons,
  type OfflineLesson,
} from '../offlineLessons';
import { SlideViewer } from './SlideViewer';

interface OfflineLessonsModalProps {
  open: boolean;
  onClose: () => void;
  initialLessonId?: string | null;
}

const SPEEDS = [0.75, 1.0, 1.25, 1.5, 1.75, 2.0];

export const OfflineLessonsModal: React.FC<OfflineLessonsModalProps> = ({
  open,
  onClose,
  initialLessonId,
}) => {
  const [lessons, setLessons] = useState<OfflineLesson[]>([]);
  const [activeLesson, setActiveLesson] = useState<OfflineLesson | null>(null);
  const [activeSlideIdx, setActiveSlideIdx] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const currentAudioUrlRef = useRef<string | null>(null);

  const refreshList = async () => {
    const items = await listOfflineLessons();
    setLessons(items);
    if (initialLessonId) {
      const found = items.find((l) => l.id === initialLessonId);
      if (found) {
        setActiveLesson(found);
        setActiveSlideIdx(0);
        return;
      }
    }
    if (!activeLesson && items.length > 0) {
      setActiveLesson(items[0]);
      setActiveSlideIdx(0);
    }
  };

  useEffect(() => {
    if (!open) {
      if (audioRef.current) {
        audioRef.current.pause();
      }
      setIsPlaying(false);
      return;
    }
    refreshList().catch(() => {});
  }, [open, initialLessonId]);

  useEffect(() => {
    if (!activeLesson?.isPdf || !activeLesson.pdfBlob) {
      setPdfBlobUrl(null);
      return;
    }
    const url = URL.createObjectURL(activeLesson.pdfBlob);
    setPdfBlobUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [activeLesson?.id]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  useEffect(() => {
    if (!open || !activeLesson) return;
    const slide = activeLesson.slides[activeSlideIdx];
    if (!slide) return;

    if (currentAudioUrlRef.current) {
      URL.revokeObjectURL(currentAudioUrlRef.current);
      currentAudioUrlRef.current = null;
    }

    const url = URL.createObjectURL(slide.audioBlob);
    currentAudioUrlRef.current = url;

    if (!audioRef.current) {
      audioRef.current = new Audio();
    }
    const audio = audioRef.current;
    audio.src = url;
    audio.playbackRate = playbackRate;

    audio.onended = () => {
      if (activeSlideIdx + 1 < activeLesson.slides.length) {
        setActiveSlideIdx((prev) => prev + 1);
      } else {
        setIsPlaying(false);
      }
    };

    if (isPlaying) {
      audio.play().catch(() => setIsPlaying(false));
    }

    return () => {
      audio.pause();
      if (currentAudioUrlRef.current) {
        URL.revokeObjectURL(currentAudioUrlRef.current);
        currentAudioUrlRef.current = null;
      }
    };
  }, [open, activeLesson?.id, activeSlideIdx]);

  const togglePlay = () => {
    if (!audioRef.current || !activeLesson) return;
    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      audioRef.current.playbackRate = playbackRate;
      audioRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
    }
  };

  const handleDelete = async (id: string) => {
    await deleteOfflineLesson(id);
    if (activeLesson?.id === id) {
      setActiveLesson(null);
      setIsPlaying(false);
    }
    await refreshList();
  };

  if (!open) return null;

  const currentSlideObj = activeLesson?.slides[activeSlideIdx];
  const mappedSlides = activeLesson
    ? activeLesson.slides.map((s) => ({
        slideNumber: s.slideNumber,
        label: s.label,
        content: s.slideContent,
      }))
    : [];

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2">
            <Headphones className="w-5 h-5 text-blue-600" />
            <h2 className="font-bold text-slate-900 text-sm sm:text-base">
              Clases Guardadas (Modo Offline)
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200"
            title="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 sm:p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-4 space-y-2 border-b lg:border-b-0 lg:border-r border-slate-200 pb-3 lg:pb-0 lg:pr-3">
            <p className="text-xs font-semibold text-slate-500 uppercase">
              Tus audios descargados ({lessons.length})
            </p>
            {lessons.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">
                Aún no tienes clases guardadas. Usa el botón "Generar audio de clase" para crear una y escucharla sin internet.
              </p>
            ) : (
              <div className="space-y-2 max-h-60 lg:max-h-[520px] overflow-y-auto">
                {lessons.map((l) => (
                  <div
                    key={l.id}
                    onClick={() => {
                      setIsPlaying(false);
                      setActiveLesson(l);
                      setActiveSlideIdx(0);
                    }}
                    className={`p-3 rounded-xl border cursor-pointer transition ${
                      activeLesson?.id === l.id
                        ? 'border-blue-500 bg-blue-50/70'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-800 truncate">{l.filename}</p>
                        <p className="text-xs text-slate-500">
                          Hojas {l.fromSlide}–{l.toSlide} ({l.slides.length} audios)
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            downloadLessonMp3(l);
                          }}
                          className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-100"
                          title="Descargar MP3 completo"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDelete(l.id);
                          }}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-100"
                          title="Eliminar"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-8 flex flex-col space-y-3">
            {activeLesson && currentSlideObj ? (
              <>
                <div className="bg-slate-900 text-white rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={activeSlideIdx <= 0}
                      onClick={() => setActiveSlideIdx((i) => Math.max(0, i - 1))}
                      className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40"
                    >
                      <SkipBack className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={togglePlay}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 font-medium text-xs"
                    >
                      {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
                      {isPlaying ? 'Pausar' : 'Reproducir'}
                    </button>
                    <button
                      type="button"
                      disabled={activeSlideIdx >= activeLesson.slides.length - 1}
                      onClick={() => setActiveSlideIdx((i) => Math.min(activeLesson.slides.length - 1, i + 1))}
                      className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40"
                    >
                      <SkipForward className="w-4 h-4" />
                    </button>
                    <span className="text-xs text-slate-300 ml-1">
                      Hoja {currentSlideObj.slideNumber} ({activeSlideIdx + 1}/{activeLesson.slides.length})
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-slate-400">Velocidad:</span>
                    {SPEEDS.map((sp) => (
                      <button
                        key={sp}
                        type="button"
                        onClick={() => setPlaybackRate(sp)}
                        className={`px-2 py-1 rounded text-xs font-medium ${
                          playbackRate === sp
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        {sp}x
                      </button>
                    ))}
                  </div>
                </div>

                <SlideViewer
                  filename={activeLesson.filename}
                  isPdf={Boolean(activeLesson.isPdf && pdfBlobUrl)}
                  pdfUrl={pdfBlobUrl}
                  slides={mappedSlides}
                  currentSlide={
                    activeLesson.isPdf && pdfBlobUrl
                      ? currentSlideObj.slideNumber
                      : activeSlideIdx + 1
                  }
                  onSlideChange={(n) => {
                    const idx = activeLesson.slides.findIndex((s) => s.slideNumber === n);
                    if (idx !== -1) setActiveSlideIdx(idx);
                    else if (n >= 1 && n <= activeLesson.slides.length) setActiveSlideIdx(n - 1);
                  }}
                  loading={false}
                />

                <div className="bg-slate-50 rounded-xl border border-slate-200 p-3">
                  <p className="text-[11px] font-semibold uppercase text-slate-500 mb-1">
                    Explicación del profesor (Hoja {currentSlideObj.slideNumber})
                  </p>
                  <p className="text-xs sm:text-sm text-slate-700 leading-relaxed max-h-32 overflow-y-auto">
                    {currentSlideObj.script}
                  </p>
                </div>
              </>
            ) : (
              <div className="h-64 flex items-center justify-center text-sm text-slate-400">
                Selecciona una clase guardada para reproducirla offline.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
