import { supabase } from './supabase';
import type {
  Folder,
  DocumentItem,
  ProfileField,
  ApiTokenItem,
  ApiTokenCreated,
} from './types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').replace(/\/+$/, '');

async function getAuthHeader(): Promise<Record<string, string>> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) {
    throw new Error('Sesión no iniciada o token expirado. Por favor inicia sesión.');
  }
  return {
    Authorization: `Bearer ${session.access_token}`,
  };
}

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const headers = await getAuthHeader();
  const url = `${API_BASE}${endpoint}`;

  const res = await fetch(url, {
    ...options,
    headers: {
      ...headers,
      ...(options.headers || {}),
    },
  });

  if (!res.ok) {
    let errorMsg = `Error en el servidor (${res.status})`;
    try {
      const errJson = await res.json();
      if (errJson?.error?.message) {
        errorMsg = errJson.error.message;
      }
    } catch {
      // Ignorar si el cuerpo no es JSON
    }
    throw new Error(errorMsg);
  }

  if (res.status === 204) {
    return null as T;
  }

  return res.json();
}

// 1. Carpetas
export async function getFolders(): Promise<Folder[]> {
  return request<Folder[]>('/folders');
}

export async function createFolder(name: string): Promise<Folder> {
  return request<Folder>('/folders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
}

export async function updateFolder(id: string, name: string): Promise<Folder> {
  return request<Folder>(`/folders/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
}

export async function deleteFolder(id: string): Promise<void> {
  return request<void>(`/folders/${id}`, { method: 'DELETE' });
}

// 2. Documentos
export async function getFolderDocuments(folderId: string): Promise<DocumentItem[]> {
  return request<DocumentItem[]>(`/folders/${folderId}/documents`);
}

export interface TutorSlide {
  slideNumber: number;
  label: string;
  content: string;
}

export interface TutorDocumentSlidesResponse {
  documentId: string;
  filename: string;
  mimeType: string;
  isPdf: boolean;
  totalSlides: number;
  slides: TutorSlide[];
}

export async function getTutorDocumentSlides(documentId: string): Promise<TutorDocumentSlidesResponse> {
  return request<TutorDocumentSlidesResponse>(`/tutor/documents/${documentId}/slides`);
}

export async function getTutorDocumentFileBlobUrl(documentId: string): Promise<string> {
  const headers = await getAuthHeader();
  const res = await fetch(`${API_BASE}/tutor/documents/${documentId}/file`, { headers });
  if (!res.ok) {
    throw new Error(`No se pudo descargar el documento (${res.status})`);
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export interface SlideAudioResponse {
  slideNumber: number;
  label: string;
  slideContent: string;
  script: string;
  audioBase64: string;
  mimeType: string;
  ttsLatencyMs: number;
}

export async function generateSlideAudio(
  documentId: string,
  payload: {
    slideNumber: number;
    voice?: string;
    rate?: string;
    previousSummary?: string;
    sourceDocumentIds?: string[];
    folderId?: string;
  },
): Promise<SlideAudioResponse> {
  return request<SlideAudioResponse>(`/tutor/documents/${documentId}/slide-audio`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export interface SyllabusBlockResponse {
  documentId: string;
  filename: string;
  fromSlide: number;
  toSlide: number;
  label: string;
  slideContent: string;
  script: string;
  audioBase64: string;
  mimeType: string;
  ttsLatencyMs: number;
}

export async function generateSyllabusBlockAudio(payload: {
  documentId: string;
  fromSlide: number;
  toSlide: number;
  syllabusFocus?: string;
  voice?: string;
  rate?: string;
  previousSummary?: string;
  isFirstBlock?: boolean;
  isLastBlock?: boolean;
}): Promise<SyllabusBlockResponse> {
  return request<SyllabusBlockResponse>('/tutor/syllabus-audio-block', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export interface CloudLessonSummary {
  id: string;
  documentId: string;
  filename: string;
  isPdf: boolean;
  voice: string;
  createdAt: string;
  fromSlide: number;
  toSlide: number;
  slideCount: number;
}

export interface CloudLessonFull extends CloudLessonSummary {
  slides: Array<{
    slideNumber: number;
    label: string;
    slideContent: string;
    script: string;
    audioBase64: string;
  }>;
}

export async function listCloudLessons(): Promise<CloudLessonSummary[]> {
  return request<CloudLessonSummary[]>('/tutor/lessons');
}

export async function saveCloudLesson(payload: Omit<CloudLessonFull, 'slideCount'>): Promise<CloudLessonSummary> {
  return request<CloudLessonSummary>('/tutor/lessons', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function getCloudLesson(lessonId: string): Promise<CloudLessonFull> {
  return request<CloudLessonFull>(`/tutor/lessons/${lessonId}`);
}

export async function downloadCloudLessonMp3(lessonId: string, filename: string): Promise<void> {
  const headers = await getAuthHeader();
  const res = await fetch(`${API_BASE}/tutor/lessons/${lessonId}/mp3`, { headers });
  if (!res.ok) {
    throw new Error(`Error descargando MP3 (${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filename.replace(/\.[^.]+$/, '')}.mp3`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function deleteCloudLesson(lessonId: string): Promise<void> {
  await request<void>(`/tutor/lessons/${lessonId}`, { method: 'DELETE' });
}

export async function uploadDocuments(folderId: string, files: File[]): Promise<DocumentItem[]> {
  const headers = await getAuthHeader();
  const formData = new FormData();
  files.forEach((f) => formData.append('files', f));

  const res = await fetch(`${API_BASE}/folders/${folderId}/documents`, {
    method: 'POST',
    headers,
    body: formData,
  });

  if (!res.ok) {
    let errorMsg = 'Error al subir documentos';
    try {
      const errJson = await res.json();
      if (errJson?.error?.message) errorMsg = errJson.error.message;
    } catch {
      // ignore
    }
    throw new Error(errorMsg);
  }

  return res.json();
}

export async function deleteDocument(documentId: string): Promise<void> {
  return request<void>(`/documents/${documentId}`, { method: 'DELETE' });
}

export async function reprocessDocument(documentId: string): Promise<DocumentItem> {
  return request<DocumentItem>(`/documents/${documentId}/reprocess`, { method: 'POST' });
}

// 3. Perfil de datos personales
export async function getProfile(): Promise<ProfileField[]> {
  return request<ProfileField[]>('/profile');
}

export async function updateProfile(fields: ProfileField[]): Promise<ProfileField[]> {
  return request<ProfileField[]>('/profile', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
}

// 4. Tokens de API
export async function getTokens(): Promise<ApiTokenItem[]> {
  return request<ApiTokenItem[]>('/tokens');
}

export async function createToken(name: string): Promise<ApiTokenCreated> {
  return request<ApiTokenCreated>('/tokens', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
}

export async function revokeToken(tokenId: string): Promise<void> {
  return request<void>(`/tokens/${tokenId}`, { method: 'DELETE' });
}

// 5. Chatbot de documentos
export async function sendFolderChatMessage(
  folderId: string,
  message: string,
  history: { role: 'user' | 'assistant'; content: string }[]
): Promise<{ reply: string; sources: { document: string; label: string }[] }> {
  return request<{ reply: string; sources: { document: string; label: string }[] }>(
    `/folders/${folderId}/chat`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, history }),
    }
  );
}
