export interface OfflineLessonSlide {
  slideNumber: number;
  label: string;
  slideContent: string;
  script: string;
  audioBlob: Blob;
}

export interface OfflineLesson {
  id: string;
  documentId: string;
  filename: string;
  isPdf: boolean;
  pdfBlob?: Blob;
  voice: string;
  createdAt: string;
  fromSlide: number;
  toSlide: number;
  slides: OfflineLessonSlide[];
}

const DB_NAME = 'formfill_offline_lessons';
const DB_VERSION = 1;
const STORE_NAME = 'lessons';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('No se pudo abrir IndexedDB'));
  });
}

export async function saveOfflineLesson(lesson: OfflineLesson): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(lesson);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Error guardando clase offline'));
  });
}

export async function listOfflineLessons(): Promise<OfflineLesson[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => {
      const items = (req.result as OfflineLesson[]) || [];
      items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      resolve(items);
    };
    req.onerror = () => reject(req.error || new Error('Error leyendo clases offline'));
  });
}

export async function deleteOfflineLesson(id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Error eliminando clase offline'));
  });
}

export function base64ToMp3Blob(base64: string, mimeType = 'audio/mpeg'): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export function downloadLessonMp3(lesson: OfflineLesson): void {
  const blobs = lesson.slides.map((s) => s.audioBlob);
  const combined = new Blob(blobs, { type: 'audio/mpeg' });
  const url = URL.createObjectURL(combined);
  const a = document.createElement('a');
  const cleanName = lesson.filename.replace(/\.[^.]+$/, '');
  a.href = url;
  a.download = `${cleanName}_hojas_${lesson.fromSlide}-${lesson.toSlide}.mp3`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
