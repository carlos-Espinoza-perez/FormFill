import React, { useState, useEffect, useRef } from 'react';
import { getFolderDocuments, uploadDocuments, deleteDocument, reprocessDocument } from '../api';
import type { Folder, DocumentItem } from '../types';

interface FolderDetailViewProps {
  folder: Folder;
  onBack: () => void;
}

export const FolderDetailView: React.FC<FolderDetailViewProps> = ({ folder, onBack }) => {
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchDocs = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const data = await getFolderDocuments(folder.id);
      setDocuments(data);
    } catch (err: unknown) {
      if (!silent) setErrorMsg(err instanceof Error ? err.message : 'Error al cargar documentos');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchDocs();
  }, [folder.id]);

  // Sondeo cada 3 segundos si hay documentos en pending o processing
  useEffect(() => {
    const hasPendingOrProcessing = documents.some(
      (d) => d.status === 'pending' || d.status === 'processing'
    );

    if (!hasPendingOrProcessing) return;

    const intervalId = setInterval(() => {
      fetchDocs(true);
    }, 3000);

    return () => clearInterval(intervalId);
  }, [documents, folder.id]);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const filesArray = Array.from(files);

    try {
      setUploading(true);
      setErrorMsg(null);
      await uploadDocuments(folder.id, filesArray);
      await fetchDocs();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al subir archivos');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDelete = async (docId: string, filename: string) => {
    if (!window.confirm(`¿Seguro que deseas eliminar "${filename}"?`)) return;
    try {
      setErrorMsg(null);
      await deleteDocument(docId);
      await fetchDocs();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al eliminar documento');
    }
  };

  const handleReprocess = async (docId: string) => {
    try {
      setErrorMsg(null);
      await reprocessDocument(docId);
      await fetchDocs();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al reprocesar documento');
    }
  };

  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const renderStatusBadge = (status: DocumentItem['status'], error?: string | null) => {
    switch (status) {
      case 'ready':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
            ✓ Listo
          </span>
        );
      case 'processing':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-800 animate-pulse">
            ⏳ Procesando...
          </span>
        );
      case 'pending':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">
            🕒 En espera
          </span>
        );
      case 'error':
        return (
          <span
            className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-800 cursor-help"
            title={error || 'Error desconocido'}
          >
            ✕ Error
          </span>
        );
    }
  };

  return (
    <div className="max-w-5xl mx-auto py-8 px-4">
      {/* Botón Volver y Encabezado */}
      <div className="mb-6">
        <button
          onClick={onBack}
          className="text-xs font-semibold text-slate-500 hover:text-slate-800 mb-2 inline-flex items-center transition"
        >
          ← Volver a Carpetas
        </button>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{folder.name}</h1>
            <p className="text-sm text-slate-500 mt-1">
              {documents.length} documento{documents.length === 1 ? '' : 's'} en esta carpeta.
            </p>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="mb-6 p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm font-medium">
          {errorMsg}
        </div>
      )}

      {/* Zona de Arrastrar y Soltar */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragOver(false);
          handleFiles(e.dataTransfer.files);
        }}
        onClick={() => fileInputRef.current?.click()}
        className={`mb-8 p-8 border-2 border-dashed rounded-2xl text-center cursor-pointer transition ${
          isDragOver
            ? 'border-blue-500 bg-blue-50/50'
            : 'border-slate-300 hover:border-slate-400 bg-white'
        }`}
      >
        <input
          type="file"
          ref={fileInputRef}
          onChange={(e) => handleFiles(e.target.files)}
          multiple
          accept=".pdf,.pptx,.docx,.txt,.md"
          className="hidden"
        />
        <div className="text-4xl mb-2">📄</div>
        <p className="font-semibold text-slate-800 text-sm">
          {uploading ? 'Subiendo archivos...' : 'Arrastra aquí tus archivos o haz clic para seleccionarlos'}
        </p>
        <p className="text-xs text-slate-400 mt-1">
          Formatos admitidos: PDF, PPTX, DOCX, TXT, MD (máximo 25 MB por archivo)
        </p>
      </div>

      {/* Tabla de Documentos */}
      {loading ? (
        <div className="text-center py-12 text-slate-400">Cargando documentos...</div>
      ) : documents.length === 0 ? (
        <div className="text-center py-12 bg-white rounded-2xl border border-slate-200 p-8">
          <p className="text-sm text-slate-500">No hay documentos en esta carpeta todavía.</p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-600">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-6 py-3.5">Nombre</th>
                  <th className="px-6 py-3.5">Tamaño</th>
                  <th className="px-6 py-3.5">Unidades</th>
                  <th className="px-6 py-3.5">Estado</th>
                  <th className="px-6 py-3.5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {documents.map((doc) => (
                  <tr key={doc.id} className="hover:bg-slate-50/80 transition">
                    <td className="px-6 py-4 font-medium text-slate-900">
                      <div className="flex flex-col">
                        <span>{doc.filename}</span>
                        {doc.error_message && (
                          <span className="text-xs text-red-600 mt-0.5 font-normal">
                            ⚠️ {doc.error_message}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">{formatBytes(doc.size_bytes)}</td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      {doc.unit_count !== null && doc.unit_count !== undefined ? `${doc.unit_count} pág/diap` : '—'}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      {renderStatusBadge(doc.status, doc.error_message)}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-right space-x-2">
                      <button
                        onClick={() => handleReprocess(doc.id)}
                        className="text-xs font-semibold text-blue-600 hover:text-blue-800"
                        title="Reprocesar texto y embeddings"
                      >
                        Reprocesar
                      </button>
                      <button
                        onClick={() => handleDelete(doc.id, doc.filename)}
                        className="text-xs font-semibold text-red-600 hover:text-red-800"
                        title="Eliminar documento"
                      >
                        Eliminar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
