import React, { useEffect, useRef, useState } from 'react';
import {
  Cloud,
  CloudDownload,
  CloudUpload,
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
  deleteCloudLesson,
  downloadCloudLessonMp3,
  getCloudLesson,
  getTutorDocumentFileBlobUrl,
  listCloudLessons,
  saveCloudLesson,
  type CloudLessonSummary,
} from '../api';
import {
  base64ToMp3Blob,
  deleteOfflineLesson,
  downloadLessonMp3,
  listOfflineLessons,
  saveOfflineLesson,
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
  const [cloudLessons, setCloudLessons] = useState<CloudLessonSummary[]>([]);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);

  const [activeLesson, setActiveLesson] = useState<OfflineLesson | null>(null);
  const [activeSlideIdx, setActiveSlideIdx] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const currentAudioUrlRef = useRef<string | null>(null);

  const refreshList = async () => {
    const localItems = await listOfflineLessons();
    setLessons(localItems);

    if (initialLessonId) {
      const found = localItems.find((l) => l.id === initialLessonId);
      if (found) {
        setActiveLesson(found);
        setActiveSlideIdx(0);
      }
    } else if (!activeLesson && localItems.length > 0) {
      setActiveLesson(localItems[0]);
      setActiveSlideIdx(0);
    }

    try {
      setCloudError(null);
      const remote = await listCloudLessons();
      setCloudLessons(remote);
    } catch {
      setCloudError('Sin conexión con la nube (mostrando solo clases locales).');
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

  const handleDeleteLocal = async (id: string) => {
    await deleteOfflineLesson(id);
    if (activeLesson?.id === id) {
      setActiveLesson(null);
      setIsPlaying(false);
    }
    await refreshList();
  };

  const handleDeleteCloud = async (id: string) => {
    await deleteCloudLesson(id);
    await refreshList();
  };

  const handleUploadLocalToCloud = async (lesson: OfflineLesson) => {
    setUploadingId(lesson.id);
    setCloudError(null);
    try {
      const slidesPayload = await Promise.all(
        lesson.slides.map(async (s) => {
          const buf = await s.audioBlob.arrayBuffer();
          const bytes = new Uint8Array(buf);
          let binary = '';
          const chunk = 0x8000;
          for (let i = 0; i < bytes.length; i += chunk) {
            binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
          }
          return {
            slideNumber: s.slideNumber,
            label: s.label,
            slideContent: s.slideContent,
            script: s.script,
            audioBase64: btoa(binary),
          };
        }),
      );
      await saveCloudLesson({
        id: lesson.id,
        documentId: lesson.documentId,
        filename: lesson.filename,
        isPdf: lesson.isPdf,
        voice: lesson.voice,
        createdAt: lesson.createdAt,
        fromSlide: lesson.fromSlide,
        toSlide: lesson.toSlide,
        slides: slidesPayload,
      });
      await refreshList();
    } catch (err: any) {
      setCloudError(err?.message || 'Error subiendo la clase a la nube');
    } finally {
      setUploadingId(null);
    }
  };

  const handleDownloadCloudToDevice = async (summary: CloudLessonSummary) => {
    setDownloadingId(summary.id);
    setCloudError(null);
    try {
      const full = await getCloudLesson(summary.id);
      let pdfBlob: Blob | undefined;
      if (full.isPdf && full.documentId) {
        try {
          const blobUrl = await getTutorDocumentFileBlobUrl(full.documentId);
          const resp = await fetch(blobUrl);
          pdfBlob = await resp.blob();
          URL.revokeObjectURL(blobUrl);
        } catch {
          // continuar sin PDF visual si falla
        }
      }

      const offlineObj: OfflineLesson = {
        id: full.id,
        documentId: full.documentId,
        filename: full.filename,
        isPdf: full.isPdf,
        pdfBlob,
        voice: full.voice,
        createdAt: full.createdAt,
        fromSlide: full.fromSlide,
        toSlide: full.toSlide,
        slides: full.slides.map((s) => ({
          slideNumber: s.slideNumber,
          label: s.label,
          slideContent: s.slideContent,
          script: s.script,
          audioBlob: base64ToMp3Blob(s.audioBase64, 'audio/mpeg'),
        })),
      };

      await saveOfflineLesson(offlineObj);
      await refreshList();
      setIsPlaying(false);
      setActiveLesson(offlineObj);
      setActiveSlideIdx(0);
    } catch (err: any) {
      setCloudError(err?.message || 'Error descargando la clase desde la nube');
    } finally {
      setDownloadingId(null);
    }
  };

  if (!open) return null;

  const localIds = new Set(lessons.map((l) => l.id));
  const cloudIds = new Set(cloudLessons.map((c) => c.id));
  const cloudOnly = cloudLessons.filter((c) => !localIds.has(c.id));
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
              Clases Guardadas (Nube y Offline)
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
          <div className="lg:col-span-4 space-y-4 border-b lg:border-b-0 lg:border-r border-slate-200 pb-3 lg:pb-0 lg:pr-3 max-h-80 lg:max-h-[580px] overflow-y-auto">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-500 uppercase">
                En este dispositivo ({lessons.length})
              </p>
              {lessons.length === 0 ? (
                <p className="text-xs text-slate-400 py-2">
                  No hay clases descargadas en este dispositivo todavía.
                </p>
              ) : (
                lessons.map((l) => (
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
                          Hojas/Bloques {l.fromSlide}–{l.toSlide} ({l.slides.length} audios)
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {!cloudIds.has(l.id) && (
                          <button
                            type="button"
                            disabled={uploadingId === l.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleUploadLocalToCloud(l);
                            }}
                            className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-100 disabled:opacity-50"
                            title="Subir a la nube para escuchar en otro dispositivo"
                          >
                            <CloudUpload className="w-4 h-4" />
                          </button>
                        )}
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
                            handleDeleteLocal(l.id);
                          }}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-100"
                          title="Eliminar de este dispositivo"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-200">
              <p className="text-xs font-semibold text-indigo-600 uppercase flex items-center gap-1.5">
                <Cloud className="w-3.5 h-3.5" />
                En tu cuenta / Nube ({cloudOnly.length})
              </p>
              {cloudError && <p className="text-[11px] text-amber-600">{cloudError}</p>}
              {cloudOnly.length === 0 ? (
                <p className="text-xs text-slate-400 py-2">
                  {cloudLessons.length > 0
                    ? 'Todas tus clases de la nube ya están descargadas aquí.'
                    : 'No hay clases pendientes en tu cuenta.'}
                </p>
              ) : (
                cloudOnly.map((c) => (
                  <div key={c.id} className="p-3 rounded-xl border border-indigo-100 bg-indigo-50/40 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-800 truncate">{c.filename}</p>
                        <p className="text-xs text-slate-500">
                          {c.slideCount} bloques/hojas · Lista en tu cuenta
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteCloud(c.id)}
                        className="p-1 rounded-lg text-rose-500 hover:bg-rose-100 shrink-0"
                        title="Eliminar de la nube"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={downloadingId === c.id}
                        onClick={() => handleDownloadCloudToDevice(c)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
                      >
                        <CloudDownload className="w-3.5 h-3.5" />
                        {downloadingId === c.id ? 'Descargando...' : 'Guardar para offline'}
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadCloudLessonMp3(c.id, c.filename)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                      >
                        <Download className="w-3.5 h-3.5" />
                        MP3
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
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
                      Bloque {activeSlideIdx + 1}/{activeLesson.slides.length}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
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
                    Explicación del profesor ({currentSlideObj.label})
                  </p>
                  <p className="text-xs sm:text-sm text-slate-700 leading-relaxed max-h-32 overflow-y-auto">
                    {currentSlideObj.script}
                  </p>
                </div>
              </>
            ) : (
              <div className="h-64 flex items-center justify-center text-sm text-slate-400 text-center px-4">
                Selecciona una clase guardada o descárgala desde "En tu cuenta / Nube" para escucharla offline.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
