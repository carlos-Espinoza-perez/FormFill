import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Volume2, RotateCcw, Send, Square, Sparkles, Play, Headphones, Download } from 'lucide-react';
import { MicVAD, utils } from '@ricky0123/vad-web';
import { supabase } from '../supabase';
import {
  generateSlideAudio,
  generateSyllabusBlockAudio,
  getFolders,
  getFolderDocuments,
  getTutorDocumentFileBlobUrl,
  getTutorDocumentSlides,
  saveCloudLesson,
  type TutorSlide,
} from '../api';
import {
  base64ToMp3Blob,
  listOfflineLessons,
  saveOfflineLesson,
  type OfflineLessonSlide,
} from '../offlineLessons';
import { OfflineLessonsModal } from './OfflineLessonsModal';
import { SlideViewer } from './SlideViewer';
import type { DocumentItem, Folder } from '../types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').replace(/\/+$/, '');
const WS_BASE = API_BASE.replace(/^http/, 'ws');

type TutorMode = 'libre' | 'guiado' | 'resumen' | 'evaluacion' | 'profundizacion';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  citations?: Array<{ filename?: string; source_label?: string }>;
  metrics?: {
    sttMs?: number;
    firstTokenMs?: number | null;
    firstAudioMs?: number | null;
    totalMs?: number;
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  };
}

const VOICES = [
  { id: 'openai:coral', label: 'OpenAI Natural — Coral (Femenina, muy fluida)' },
  { id: 'openai:ash', label: 'OpenAI Natural — Ash (Masculina, muy fluida)' },
  { id: 'es-NI-YolandaNeural', label: 'Gratis — Nicaragua (Yolanda)' },
  { id: 'es-NI-FedericoNeural', label: 'Gratis — Nicaragua (Federico)' },
  { id: 'es-US-PalomaNeural', label: 'Gratis — Latino (Paloma)' },
  { id: 'es-US-AlonsoNeural', label: 'Gratis — Latino (Alonso)' },
  { id: 'es-MX-DaliaNeural', label: 'Gratis — México (Dalia)' },
  { id: 'es-CO-SalomeNeural', label: 'Gratis — Colombia (Salomé)' },
];

const MODES: Array<{ id: TutorMode; label: string }> = [
  { id: 'libre', label: 'Explicación libre' },
  { id: 'guiado', label: 'Explicación guiada' },
  { id: 'resumen', label: 'Resumen' },
  { id: 'evaluacion', label: 'Evaluación' },
  { id: 'profundizacion', label: 'Profundización' },
];

export const VoiceTutorView: React.FC<{ initialFolderId?: string }> = ({ initialFolderId }) => {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string>(initialFolderId || '');
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [selectedDocId, setSelectedDocId] = useState<string>('');

  // Estado del visor de presentación
  const [docFilename, setDocFilename] = useState<string>('');
  const [docIsPdf, setDocIsPdf] = useState<boolean>(false);
  const [docPdfUrl, setDocPdfUrl] = useState<string | null>(null);
  const [slides, setSlides] = useState<TutorSlide[]>([]);
  const [currentSlide, setCurrentSlide] = useState<number>(1);
  const [loadingDoc, setLoadingDoc] = useState<boolean>(false);

  const [mode, setMode] = useState<TutorMode>('guiado');
  const [voice, setVoice] = useState<string>('es-NI-YolandaNeural');

  const [wsConnected, setWsConnected] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);
  const [statusLabel, setStatusLabel] = useState<string>('Listo para conversar');
  const [isSpeakingUser, setIsSpeakingUser] = useState(false);
  const [isAssistantSpeaking, setIsAssistantSpeaking] = useState(false);
  const [textInput, setTextInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [wideMode, setWideMode] = useState<boolean>(false);
  const [sessionTokens, setSessionTokens] = useState<{ input: number; output: number }>({ input: 0, output: 0 });

  // Generador y reproductor de audio de clase offline
  const [showGenModal, setShowGenModal] = useState<boolean>(false);
  const [genMode, setGenMode] = useState<'single' | 'syllabus'>('syllabus');
  const [genFromSlide, setGenFromSlide] = useState<number>(1);
  const [genToSlide, setGenToSlide] = useState<number>(1);
  const [genRate, setGenRate] = useState<string>('+10%');
  const [genSourceIds, setGenSourceIds] = useState<string[]>([]);
  const [syllabusDocIds, setSyllabusDocIds] = useState<string[]>([]);
  const [syllabusFocus, setSyllabusFocus] = useState<string>('');
  const [syllabusBlockSize, setSyllabusBlockSize] = useState<number>(12);
  const [isGeneratingAudio, setIsGeneratingAudio] = useState<boolean>(false);
  const [genProgress, setGenProgress] = useState<{ current: number; total: number; label?: string } | null>(null);
  const genCancelRef = useRef<boolean>(false);

  const [showOfflineModal, setShowOfflineModal] = useState<boolean>(false);
  const [offlineCount, setOfflineCount] = useState<number>(0);
  const [lastSavedLessonId, setLastSavedLessonId] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const vadRef = useRef<MicVAD | null>(null);
  const activeTurnIdRef = useRef<string | null>(null);
  const audioQueueRef = useRef<Array<{ turnId: string; url: string; slideNumber?: number | null; text?: string }>>([]);
  const currentAudioRef = useRef<HTMLAudioElement | null>(null);
  const isPlayingRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const configRef = useRef({ selectedFolderId, selectedDocId, currentSlide, totalSlides: slides.length, mode, voice });
  useEffect(() => {
    configRef.current = {
      selectedFolderId,
      selectedDocId,
      currentSlide,
      totalSlides: slides.length,
      mode,
      voice,
    };
  }, [selectedFolderId, selectedDocId, currentSlide, slides.length, mode, voice]);

  useEffect(() => {
    listOfflineLessons().then((items) => setOfflineCount(items.length)).catch(() => {});
    getFolders()
      .then((list: Folder[]) => {
        setFolders(list);
        if (!selectedFolderId && list.length > 0) {
          setSelectedFolderId(list[0].id);
        }
      })
      .catch((err: Error) => setErrorMsg(err.message));
  }, []);

  useEffect(() => {
    if (!selectedFolderId) {
      setDocuments([]);
      setSelectedDocId('');
      return;
    }
    getFolderDocuments(selectedFolderId)
      .then((docs: DocumentItem[]) => {
        const ready = docs.filter((d) => d.status === 'ready');
        setDocuments(ready);
        if (ready.length > 0) {
          setSelectedDocId((prev) => (ready.some((d) => d.id === prev) ? prev : ready[0].id));
        } else {
          setSelectedDocId('');
        }
      })
      .catch(() => {
        setDocuments([]);
        setSelectedDocId('');
      });
  }, [selectedFolderId]);

  // Cargar diapositivas + archivo PDF cuando cambia el documento seleccionado
  useEffect(() => {
    let revokedUrl: string | null = null;
    let cancelled = false;

    if (!selectedDocId) {
      setDocFilename('');
      setDocIsPdf(false);
      setDocPdfUrl(null);
      setSlides([]);
      setCurrentSlide(1);
      return;
    }

    setLoadingDoc(true);
    setErrorMsg(null);

    getTutorDocumentSlides(selectedDocId)
      .then(async (res) => {
        if (cancelled) return;
        setDocFilename(res.filename);
        setDocIsPdf(res.isPdf);
        setSlides(res.slides);
        setCurrentSlide(1);
        setGenFromSlide(1);
        setGenToSlide(Math.max(1, res.slides.length));

        if (res.isPdf) {
          const blobUrl = await getTutorDocumentFileBlobUrl(selectedDocId);
          if (cancelled) {
            URL.revokeObjectURL(blobUrl);
            return;
          }
          revokedUrl = blobUrl;
          setDocPdfUrl(blobUrl);
        } else {
          setDocPdfUrl(null);
        }
      })
      .catch((err: Error) => {
        if (!cancelled) setErrorMsg(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoadingDoc(false);
      });

    return () => {
      cancelled = true;
      if (revokedUrl) URL.revokeObjectURL(revokedUrl);
    };
  }, [selectedDocId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const stopAudioPlayback = () => {
    if (currentAudioRef.current) {
      currentAudioRef.current.pause();
      currentAudioRef.current.src = '';
      currentAudioRef.current = null;
    }
    for (const item of audioQueueRef.current) {
      URL.revokeObjectURL(item.url);
    }
    audioQueueRef.current = [];
    isPlayingRef.current = false;
    setIsAssistantSpeaking(false);
  };

  const playNextInQueue = () => {
    if (isPlayingRef.current) return;
    const next = audioQueueRef.current.shift();
    if (!next) {
      setIsAssistantSpeaking(false);
      return;
    }
    if (next.turnId !== activeTurnIdRef.current) {
      URL.revokeObjectURL(next.url);
      playNextInQueue();
      return;
    }

    // Sincronizar el visor y mostrar el texto exactamente cuando empieza a sonar esa frase
    if (next.slideNumber && next.slideNumber >= 1) {
      const maxSlides = configRef.current.totalSlides;
      const target = maxSlides > 0 ? Math.min(next.slideNumber, maxSlides) : next.slideNumber;
      setCurrentSlide(target);
    }
    if (next.text) {
      setStatusLabel('Profesor hablando...');
      setMessages((prev) => {
        const assistantId = `a-${next.turnId}`;
        const exists = prev.some((m) => m.id === assistantId);
        if (exists) {
          return prev.map((m) =>
            m.id === assistantId ? { ...m, text: m.text ? `${m.text} ${next.text}` : next.text! } : m,
          );
        }
        return [...prev, { id: assistantId, role: 'assistant', text: next.text! }];
      });
    }

    isPlayingRef.current = true;
    setIsAssistantSpeaking(true);
    const audio = new Audio(next.url);
    currentAudioRef.current = audio;

    const cleanupAndNext = () => {
      URL.revokeObjectURL(next.url);
      if (currentAudioRef.current === audio) {
        currentAudioRef.current = null;
      }
      isPlayingRef.current = false;
      playNextInQueue();
    };

    audio.onended = cleanupAndNext;
    audio.onerror = cleanupAndNext;
    audio.play().catch(cleanupAndNext);
  };

  const enqueueAudioChunk = (
    turnId: string,
    base64: string,
    mimeType: string,
    slideNum?: number | null,
    text?: string,
  ) => {
    if (turnId !== activeTurnIdRef.current) return;
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: mimeType });
    const url = URL.createObjectURL(blob);
    audioQueueRef.current.push({ turnId, url, slideNumber: slideNum, text });
    playNextInQueue();
  };

  const triggerBargeIn = () => {
    const prevTurn = activeTurnIdRef.current;
    stopAudioPlayback();
    if (prevTurn && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'cancel', turnId: prevTurn }));
    }
    activeTurnIdRef.current = null;
  };

  const ensureWebSocket = async (): Promise<WebSocket> => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      return wsRef.current;
    }

    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) {
      throw new Error('Sesión expirada. Recarga la página para volver a iniciar sesión.');
    }

    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${WS_BASE}/tutor/ws?token=${encodeURIComponent(session.access_token)}`);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        setErrorMsg(null);
        resolve(ws);
      };

      ws.onerror = () => {
        setErrorMsg('No se pudo conectar con el servidor de voz (/tutor/ws).');
        reject(new Error('WebSocket connection error'));
      };

      ws.onclose = () => {
        setWsConnected(false);
        wsRef.current = null;
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        const turnId: string | undefined = msg.turnId;

        if (msg.type === 'transcript') {
          if (turnId !== activeTurnIdRef.current) return;
          setStatusLabel(`Escuché: "${msg.text}" — pensando...`);
          setMessages((prev) => [
            ...prev,
            { id: `u-${turnId}`, role: 'user', text: msg.text },
          ]);
        } else if (msg.type === 'citations') {
          if (turnId !== activeTurnIdRef.current) return;
          setMessages((prev) => {
            const assistantId = `a-${turnId}`;
            const exists = prev.some((m) => m.id === assistantId);
            if (exists) {
              return prev.map((m) => (m.id === assistantId ? { ...m, citations: msg.citations } : m));
            }
            return [...prev, { id: assistantId, role: 'assistant', text: '', citations: msg.citations }];
          });
        } else if (msg.type === 'text_delta') {
          if (turnId !== activeTurnIdRef.current) return;
          setStatusLabel('Profesor respondiendo...');
          setMessages((prev) => {
            const assistantId = `a-${turnId}`;
            const exists = prev.some((m) => m.id === assistantId);
            if (exists) {
              return prev.map((m) => (m.id === assistantId ? { ...m, text: m.text + msg.delta } : m));
            }
            return [...prev, { id: assistantId, role: 'assistant', text: msg.delta }];
          });
        } else if (msg.type === 'audio_chunk') {
          if (turnId && turnId === activeTurnIdRef.current) {
            enqueueAudioChunk(turnId, msg.audioBase64, msg.mimeType || 'audio/mpeg', msg.slideNumber, msg.text);
          }
        } else if (msg.type === 'done') {
          if (turnId === activeTurnIdRef.current) {
            setStatusLabel(voiceActive ? 'Escuchando...' : 'Listo para conversar');
            if (msg.metrics) {
              setMessages((prev) =>
                prev.map((m) => (m.id === `a-${turnId}` ? { ...m, metrics: msg.metrics } : m)),
              );
              if (msg.metrics.inputTokens || msg.metrics.outputTokens) {
                setSessionTokens((prev) => ({
                  input: prev.input + (msg.metrics.inputTokens || 0),
                  output: prev.output + (msg.metrics.outputTokens || 0),
                }));
              }
            }
          }
        } else if (msg.type === 'cancelled') {
          setStatusLabel('Interrumpido — escuchando...');
        } else if (msg.type === 'reset_ok') {
          setMessages([]);
          setStatusLabel('Conversación reiniciada');
        } else if (msg.type === 'error') {
          setErrorMsg(msg.message || 'Error procesando el turno de voz');
          setStatusLabel('Error en el turno');
        }
      };
    });
  };

  useEffect(() => {
    return () => {
      stopAudioPlayback();
      vadRef.current?.destroy().catch(() => {});
      wsRef.current?.close();
    };
  }, []);

  const toggleVoiceMode = async () => {
    setErrorMsg(null);
    if (voiceActive) {
      await vadRef.current?.pause();
      setVoiceActive(false);
      setIsSpeakingUser(false);
      setStatusLabel('Micrófono pausado');
      return;
    }

    try {
      setStatusLabel('Conectando micrófono y VAD...');
      const ws = await ensureWebSocket();

      if (!vadRef.current) {
        const vad = await MicVAD.new({
          baseAssetPath: '/vad/',
          onnxWASMBasePath: 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/',
          model: 'v5',
          getStream: () =>
            navigator.mediaDevices.getUserMedia({
              audio: {
                channelCount: 1,
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              },
            }),
          onSpeechRealStart: () => {
            setIsSpeakingUser(true);
            setStatusLabel('Detectando voz...');
            if (isPlayingRef.current || activeTurnIdRef.current) {
              triggerBargeIn();
            }
          },
          onVADMisfire: () => {
            setIsSpeakingUser(false);
          },
          onSpeechEnd: (audio: Float32Array) => {
            setIsSpeakingUser(false);
            if (!ws || ws.readyState !== WebSocket.OPEN) return;

            const wavBuffer = utils.encodeWAV(audio);
            const audioBase64 = utils.arrayBufferToBase64(wavBuffer);
            const turnId = `turn-${Date.now()}`;
            activeTurnIdRef.current = turnId;
            setStatusLabel('Transcribiendo (Groq Whisper)...');

            const cfg = configRef.current;
            ws.send(JSON.stringify({
              type: 'audio',
              turnId,
              audioBase64,
              mimeType: 'audio/wav',
              folderId: cfg.selectedFolderId || null,
              documentId: cfg.selectedDocId || null,
              slideNumber: cfg.currentSlide || 1,
              mode: cfg.mode,
              voice: cfg.voice,
            }));
          },
        });
        vadRef.current = vad;
      }

      await vadRef.current.start();
      setVoiceActive(true);
      setStatusLabel('Escuchando... habla cuando quieras');
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo iniciar el micrófono / VAD');
      setStatusLabel('Error al activar micrófono');
    }
  };

  const sendPromptTurn = async (promptText: string) => {
    const text = promptText.trim();
    if (!text) return;
    setErrorMsg(null);
    try {
      const ws = await ensureWebSocket();
      triggerBargeIn();
      const turnId = `turn-${Date.now()}`;
      activeTurnIdRef.current = turnId;
      setMessages((prev) => [...prev, { id: `u-${turnId}`, role: 'user', text }]);
      setStatusLabel('Profesor pensando...');

      ws.send(JSON.stringify({
        type: 'text',
        turnId,
        text,
        folderId: selectedFolderId || null,
        documentId: selectedDocId || null,
        slideNumber: currentSlide || 1,
        mode,
        voice,
      }));
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo enviar el mensaje');
    }
  };

  const sendTextTurn = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = textInput.trim();
    if (!text) return;
    setTextInput('');
    await sendPromptTurn(text);
  };

  const handleReset = () => {
    triggerBargeIn();
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'reset' }));
    } else {
      setMessages([]);
    }
  };

  const startGenerateClassAudio = async () => {
    if (!selectedDocId || slides.length === 0) return;
    const from = Math.max(1, Math.min(genFromSlide, slides.length));
    const to = Math.max(from, Math.min(genToSlide, slides.length));
    const total = to - from + 1;

    genCancelRef.current = false;
    setIsGeneratingAudio(true);
    setGenProgress({ current: 0, total });
    setErrorMsg(null);

    const generatedSlides: OfflineLessonSlide[] = [];
    const cloudSlides: Array<{
      slideNumber: number;
      label: string;
      slideContent: string;
      script: string;
      audioBase64: string;
    }> = [];
    let prevSummary = '';

    try {
      let pdfBlob: Blob | undefined;
      if (docIsPdf && docPdfUrl) {
        try {
          const resp = await fetch(docPdfUrl);
          pdfBlob = await resp.blob();
        } catch {
          // continuar sin blob PDF si falla
        }
      }

      for (let n = from; n <= to; n++) {
        if (genCancelRef.current) break;
        setGenProgress({ current: n - from + 1, total });

        const res = await generateSlideAudio(selectedDocId, {
          slideNumber: n,
          voice,
          rate: genRate,
          previousSummary: prevSummary,
          sourceDocumentIds: genSourceIds,
          folderId: selectedFolderId || undefined,
        });

        generatedSlides.push({
          slideNumber: res.slideNumber,
          label: res.label,
          slideContent: res.slideContent,
          script: res.script,
          audioBlob: base64ToMp3Blob(res.audioBase64, res.mimeType),
        });
        cloudSlides.push({
          slideNumber: res.slideNumber,
          label: res.label,
          slideContent: res.slideContent,
          script: res.script,
          audioBase64: res.audioBase64,
        });
        prevSummary = res.script.slice(-260);
      }

      if (generatedSlides.length > 0) {
        const lessonId = `lesson-${selectedDocId}-${Date.now()}`;
        const createdAt = new Date().toISOString();
        await saveOfflineLesson({
          id: lessonId,
          documentId: selectedDocId,
          filename: docFilename || 'Presentacion',
          isPdf: docIsPdf,
          pdfBlob,
          voice,
          createdAt,
          fromSlide: generatedSlides[0].slideNumber,
          toSlide: generatedSlides[generatedSlides.length - 1].slideNumber,
          slides: generatedSlides,
        });
        try {
          await saveCloudLesson({
            id: lessonId,
            documentId: selectedDocId,
            filename: docFilename || 'Presentacion',
            isPdf: docIsPdf,
            voice,
            createdAt,
            fromSlide: generatedSlides[0].slideNumber,
            toSlide: generatedSlides[generatedSlides.length - 1].slideNumber,
            slides: cloudSlides,
          });
        } catch {
          // Si falla la nube, al menos quedó guardado localmente
        }
        const items = await listOfflineLessons();
        setOfflineCount(items.length);
        setLastSavedLessonId(lessonId);
        setShowGenModal(false);
        setShowOfflineModal(true);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error generando el audio de la clase');
    } finally {
      setIsGeneratingAudio(false);
      setGenProgress(null);
    }
  };

  const startGenerateSyllabusAudio = async () => {
    const selectedDocs = documents.filter((d) => syllabusDocIds.includes(d.id));
    if (selectedDocs.length === 0) {
      setErrorMsg('Selecciona al menos un documento del temario.');
      return;
    }

    genCancelRef.current = false;
    setIsGeneratingAudio(true);
    setErrorMsg(null);

    try {
      // 1. Calcular los bloques de todos los documentos seleccionados
      const blocks: Array<{ doc: DocumentItem; fromSlide: number; toSlide: number }> = [];
      for (const doc of selectedDocs) {
        const meta = await getTutorDocumentSlides(doc.id);
        const total = Math.max(1, meta.totalSlides);
        const step = Math.max(4, syllabusBlockSize);
        for (let start = 1; start <= total; start += step) {
          blocks.push({
            doc,
            fromSlide: start,
            toSlide: Math.min(total, start + step - 1),
          });
        }
      }

      if (blocks.length === 0) {
        throw new Error('No se encontraron hojas procesadas en los documentos seleccionados.');
      }

      const generatedBlocks: OfflineLessonSlide[] = [];
      const cloudBlocks: Array<{
        slideNumber: number;
        label: string;
        slideContent: string;
        script: string;
        audioBase64: string;
      }> = [];
      let prevSummary = '';

      for (let i = 0; i < blocks.length; i++) {
        if (genCancelRef.current) break;
        const b = blocks[i];
        setGenProgress({
          current: i + 1,
          total: blocks.length,
          label: `${b.doc.filename} (hojas ${b.fromSlide}-${b.toSlide})`,
        });

        const res = await generateSyllabusBlockAudio({
          documentId: b.doc.id,
          fromSlide: b.fromSlide,
          toSlide: b.toSlide,
          syllabusFocus,
          voice,
          rate: genRate,
          previousSummary: prevSummary,
          isFirstBlock: i === 0,
          isLastBlock: i === blocks.length - 1,
        });

        generatedBlocks.push({
          slideNumber: i + 1,
          label: res.label,
          slideContent: res.slideContent,
          script: res.script,
          audioBlob: base64ToMp3Blob(res.audioBase64, res.mimeType),
        });
        cloudBlocks.push({
          slideNumber: i + 1,
          label: res.label,
          slideContent: res.slideContent,
          script: res.script,
          audioBase64: res.audioBase64,
        });
        prevSummary = res.script.slice(-280);
      }

      if (generatedBlocks.length > 0) {
        const folderName = folders.find((f) => f.id === selectedFolderId)?.name || 'Temario_Completo';
        const lessonId = `syllabus-${Date.now()}`;
        const createdAt = new Date().toISOString();
        await saveOfflineLesson({
          id: lessonId,
          documentId: selectedDocs[0].id,
          filename: `${folderName} (Clase Completa)`,
          isPdf: false,
          voice,
          createdAt,
          fromSlide: 1,
          toSlide: generatedBlocks.length,
          slides: generatedBlocks,
        });
        try {
          await saveCloudLesson({
            id: lessonId,
            documentId: selectedDocs[0].id,
            filename: `${folderName} (Clase Completa)`,
            isPdf: false,
            voice,
            createdAt,
            fromSlide: 1,
            toSlide: generatedBlocks.length,
            slides: cloudBlocks,
          });
        } catch {
          // Si falla la nube, quedó guardado localmente
        }
        const items = await listOfflineLessons();
        setOfflineCount(items.length);
        setLastSavedLessonId(lessonId);
        setShowGenModal(false);
        setShowOfflineModal(true);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error generando la clase completa del temario');
    } finally {
      setIsGeneratingAudio(false);
      setGenProgress(null);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-2.5 sm:px-4 py-3 sm:py-5 space-y-3 sm:space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-blue-600" />
            <h1 className="text-lg font-bold text-slate-900">Profesor IA con Visor Sincronizado</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(sessionTokens.input > 0 || sessionTokens.output > 0) && (
              <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-600">
                Tokens sesión: {sessionTokens.input.toLocaleString()} in / {sessionTokens.output.toLocaleString()} out
              </span>
            )}
            {wideMode && (
              <>
                <button
                  onClick={toggleVoiceMode}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white ${
                    voiceActive ? 'bg-rose-600 hover:bg-rose-700' : 'bg-blue-600 hover:bg-blue-700'
                  }`}
                >
                  {voiceActive ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                  {voiceActive ? 'Pausar mic' : 'Activar voz'}
                </button>
                {isAssistantSpeaking && (
                  <button
                    onClick={triggerBargeIn}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-amber-100 text-amber-800 hover:bg-amber-200"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    Interrumpir
                  </button>
                )}
              </>
            )}
            <span
              className={`px-2.5 py-1 rounded-full text-xs font-medium ${
                wsConnected ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
              }`}
            >
              {wsConnected ? 'WS Conectado' : 'WS Desconectado'}
            </span>
            {selectedDocId && (
              <button
                type="button"
                onClick={() => sendPromptTurn(`Comienza a explicarme la clase desde la hoja ${currentSlide} y ve avanzando.`)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Explicar clase
              </button>
            )}
            {documents.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setGenSourceIds(documents.filter((d) => d.id !== selectedDocId).map((d) => d.id));
                  setSyllabusDocIds(documents.map((d) => d.id));
                  setShowGenModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 text-white hover:bg-indigo-700"
              >
                <Download className="w-3.5 h-3.5" />
                Generar audio de clase
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setLastSavedLessonId(null);
                setShowOfflineModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
            >
              <Headphones className="w-3.5 h-3.5" />
              Clases Offline ({offlineCount})
            </button>
            <button
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 text-slate-600 hover:bg-slate-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reiniciar
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Carpeta de estudio</label>
            <select
              value={selectedFolderId}
              onChange={(e) => {
                setSelectedFolderId(e.target.value);
                setSelectedDocId('');
              }}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm bg-white"
            >
              <option value="">Sin carpeta</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Presentación / Documento</label>
            <select
              value={selectedDocId}
              onChange={(e) => setSelectedDocId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm bg-white"
            >
              <option value="">Ninguno</option>
              {documents.map((d) => (
                <option key={d.id} value={d.id}>{d.filename}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Modo de estudio</label>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as TutorMode)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm bg-white"
            >
              {MODES.map((m) => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Voz en español</label>
            <select
              value={voice}
              onChange={(e) => setVoice(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm bg-white"
            >
              {VOICES.map((v) => (
                <option key={v.id} value={v.id}>{v.label}</option>
              ))}
            </select>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-sm text-rose-700">
            {errorMsg}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className={wideMode ? 'lg:col-span-12' : 'lg:col-span-7'}>
          <SlideViewer
            filename={docFilename}
            isPdf={docIsPdf}
            pdfUrl={docPdfUrl}
            slides={slides}
            currentSlide={currentSlide}
            onSlideChange={setCurrentSlide}
            loading={loadingDoc}
            wideMode={wideMode}
            onToggleWideMode={() => setWideMode((prev) => !prev)}
            voiceActive={voiceActive}
            onToggleVoice={toggleVoiceMode}
            onExplainClass={() =>
              sendPromptTurn(`Comienza a explicarme la clase desde la hoja ${currentSlide} y ve avanzando.`)
            }
            isAssistantSpeaking={isAssistantSpeaking}
            onInterrupt={triggerBargeIn}
          />
        </div>

        {!wideMode && (
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col h-[380px] sm:h-[460px] lg:h-[600px]">
          <div className="p-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                onClick={toggleVoiceMode}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-medium text-xs transition shadow-sm ${
                  voiceActive
                    ? 'bg-rose-600 hover:bg-rose-700 text-white'
                    : 'bg-blue-600 hover:bg-blue-700 text-white'
                }`}
              >
                {voiceActive ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                {voiceActive ? 'Pausar mic' : 'Activar voz'}
              </button>

              {isAssistantSpeaking && (
                <button
                  onClick={triggerBargeIn}
                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-medium bg-amber-100 text-amber-800 hover:bg-amber-200"
                >
                  <Square className="w-3 h-3 fill-current" />
                  Interrumpir
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              {isSpeakingUser && <span className="text-rose-600 font-semibold animate-pulse">● Hablando</span>}
              {isAssistantSpeaking && (
                <span className="inline-flex items-center gap-1 text-blue-600 font-medium">
                  <Volume2 className="w-3.5 h-3.5 animate-pulse" />
                  Voz
                </span>
              )}
              <span className="truncate max-w-[160px]">{statusLabel}</span>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {messages.length === 0 ? (
              <div className="h-full flex items-center justify-center text-center text-slate-400 text-xs px-4">
                Activa el micrófono y dile "Comienza a explicarme la clase". El visor cambiará de hoja según hable y puedes interrumpirlo en cualquier momento.
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[90%] rounded-2xl px-3.5 py-2 text-sm whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-800'
                    }`}
                  >
                    {m.text || '...'}
                  </div>
                  {m.metrics && (
                    <span className="text-[10px] text-slate-400 mt-1 px-1">
                      STT: {m.metrics.sttMs ?? 0}ms · 1er audio: {m.metrics.firstAudioMs ?? '-'}ms
                      {m.metrics.totalTokens ? ` · ${m.metrics.totalTokens} tokens` : ''}
                    </span>
                  )}
                </div>
              ))
            )}
            <div ref={messagesEndRef} />
          </div>

          <form onSubmit={sendTextTurn} className="border-t border-slate-200 p-2.5 flex gap-2">
            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder="Escribe o usa el micrófono..."
              className="flex-1 rounded-xl border border-slate-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
        )}
      </div>

      {showGenModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-lg p-5 space-y-4 max-h-[92vh] overflow-y-auto">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Download className="w-5 h-5 text-indigo-600" />
              Generar audio de clase (para estudiar offline)
            </h2>

            <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1 rounded-xl">
              <button
                type="button"
                disabled={isGeneratingAudio}
                onClick={() => setGenMode('syllabus')}
                className={`py-1.5 px-3 rounded-lg text-xs font-semibold transition ${
                  genMode === 'syllabus'
                    ? 'bg-white text-indigo-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Todo el temario (1 solo audio)
              </button>
              <button
                type="button"
                disabled={isGeneratingAudio || !selectedDocId}
                onClick={() => setGenMode('single')}
                className={`py-1.5 px-3 rounded-lg text-xs font-semibold transition disabled:opacity-40 ${
                  genMode === 'single'
                    ? 'bg-white text-indigo-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                1 Documento (hoja por hoja)
              </button>
            </div>

            {genMode === 'syllabus' ? (
              <div className="space-y-3">
                <p className="text-xs text-slate-500">
                  Une todos los documentos que marques en <strong>una sola clase continua</strong> y un único MP3 descargable para estudiar sin internet.
                </p>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-600">
                      Documentos a incluir ({syllabusDocIds.length}/{documents.length})
                    </label>
                    <button
                      type="button"
                      disabled={isGeneratingAudio}
                      onClick={() =>
                        setSyllabusDocIds((prev) =>
                          prev.length === documents.length ? [] : documents.map((d) => d.id),
                        )
                      }
                      className="text-[11px] font-medium text-indigo-600 hover:underline"
                    >
                      {syllabusDocIds.length === documents.length ? 'Quitar todos' : 'Seleccionar todos'}
                    </button>
                  </div>
                  <div className="max-h-32 overflow-y-auto rounded-lg border border-slate-200 p-2 space-y-1 bg-slate-50">
                    {documents.map((d) => (
                      <label key={d.id} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={isGeneratingAudio}
                          checked={syllabusDocIds.includes(d.id)}
                          onChange={(e) =>
                            setSyllabusDocIds((prev) =>
                              e.target.checked ? [...prev, d.id] : prev.filter((id) => id !== d.id),
                            )
                          }
                          className="rounded border-slate-300 text-indigo-600"
                        />
                        <span className="truncate">{d.filename}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Temario o enfoque del examen (opcional)
                  </label>
                  <textarea
                    rows={3}
                    disabled={isGeneratingAudio}
                    value={syllabusFocus}
                    onChange={(e) => setSyllabusFocus(e.target.value)}
                    placeholder="Pega aquí el temario o indicaciones (ej: evaluar dominio conceptual de los 3 laboratorios sin programación)..."
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Detalle por bloque</label>
                    <select
                      value={syllabusBlockSize}
                      disabled={isGeneratingAudio}
                      onChange={(e) => setSyllabusBlockSize(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm bg-white"
                    >
                      <option value={8}>Detallado (~8 hojas/bloque)</option>
                      <option value={12}>Equilibrado (~12 hojas/bloque)</option>
                      <option value={18}>Resumen ágil (~18 hojas/bloque)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Ritmo base</label>
                    <select
                      value={genRate}
                      disabled={isGeneratingAudio}
                      onChange={(e) => setGenRate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm bg-white"
                    >
                      <option value="+0%">Normal</option>
                      <option value="+10%">Fluido (+10%)</option>
                      <option value="+20%">Ágil (+20%)</option>
                    </select>
                  </div>
                </div>
              </div>
            ) : (
              <>
                <p className="text-xs text-slate-500">
                  El profesor interpretará cada hoja usando los conceptos escritos de <strong>{docFilename}</strong> y lo guardará en tu dispositivo para escucharlo sin internet y a la velocidad que quieras.
                </p>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Desde hoja</label>
                    <input
                      type="number"
                      min={1}
                      max={slides.length}
                      value={genFromSlide}
                      disabled={isGeneratingAudio}
                      onChange={(e) => setGenFromSlide(Number(e.target.value) || 1)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Hasta hoja</label>
                    <input
                      type="number"
                      min={1}
                      max={slides.length}
                      value={genToSlide}
                      disabled={isGeneratingAudio}
                      onChange={(e) => setGenToSlide(Number(e.target.value) || slides.length)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Ritmo base</label>
                    <select
                      value={genRate}
                      disabled={isGeneratingAudio}
                      onChange={(e) => setGenRate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm bg-white"
                    >
                      <option value="+0%">Normal</option>
                      <option value="+10%">Fluido (+10%)</option>
                      <option value="+20%">Ágil (+20%)</option>
                    </select>
                  </div>
                </div>

                {documents.filter((d) => d.id !== selectedDocId).length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-slate-600">
                        Fuentes adicionales (prácticas, guías, libros)
                      </label>
                      <button
                        type="button"
                        disabled={isGeneratingAudio}
                        onClick={() => {
                          const others = documents.filter((d) => d.id !== selectedDocId).map((d) => d.id);
                          setGenSourceIds((prev) => (prev.length === others.length ? [] : others));
                        }}
                        className="text-[11px] font-medium text-indigo-600 hover:underline"
                      >
                        {genSourceIds.length === documents.filter((d) => d.id !== selectedDocId).length
                          ? 'Quitar todas'
                          : 'Seleccionar todas'}
                      </button>
                    </div>
                    <div className="max-h-32 overflow-y-auto rounded-lg border border-slate-200 p-2 space-y-1 bg-slate-50">
                      {documents
                        .filter((d) => d.id !== selectedDocId)
                        .map((d) => {
                          const checked = genSourceIds.includes(d.id);
                          return (
                            <label key={d.id} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                              <input
                                type="checkbox"
                                disabled={isGeneratingAudio}
                                checked={checked}
                                onChange={(e) => {
                                  setGenSourceIds((prev) =>
                                    e.target.checked ? [...prev, d.id] : prev.filter((id) => id !== d.id),
                                  );
                                }}
                                className="rounded border-slate-300 text-indigo-600"
                              />
                              <span className="truncate">{d.filename}</span>
                            </label>
                          );
                        })}
                    </div>
                  </div>
                )}
              </>
            )}

            {genProgress && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-indigo-700 font-medium gap-2">
                  <span className="truncate">
                    Generando {genProgress.current} de {genProgress.total}
                    {genProgress.label ? `: ${genProgress.label}` : '...'}
                  </span>
                  <span className="shrink-0">{Math.round((genProgress.current / genProgress.total) * 100)}%</span>
                </div>
                <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                  <div
                    className="bg-indigo-600 h-2 transition-all"
                    style={{ width: `${(genProgress.current / genProgress.total) * 100}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              {isGeneratingAudio ? (
                <button
                  type="button"
                  onClick={() => {
                    genCancelRef.current = true;
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-medium bg-rose-100 text-rose-700 hover:bg-rose-200"
                >
                  Detener y guardar lo generado
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setShowGenModal(false)}
                    className="px-4 py-2 rounded-xl text-xs font-medium border border-slate-200 text-slate-600 hover:bg-slate-50"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={genMode === 'syllabus' ? startGenerateSyllabusAudio : startGenerateClassAudio}
                    className="px-4 py-2 rounded-xl text-xs font-medium bg-indigo-600 text-white hover:bg-indigo-700"
                  >
                    {genMode === 'syllabus' ? 'Generar clase completa (1 audio)' : 'Generar y guardar offline'}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      <OfflineLessonsModal
        open={showOfflineModal}
        onClose={() => setShowOfflineModal(false)}
        initialLessonId={lastSavedLessonId}
      />
    </div>
  );
};
