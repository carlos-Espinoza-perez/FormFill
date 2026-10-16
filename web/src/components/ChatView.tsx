import React, { useState, useEffect, useRef } from 'react';
import { getFolders, sendFolderChatMessage } from '../api';
import type { Folder, ChatMessage } from '../types';

interface ChatViewProps {
  initialFolderId?: string;
}

export const ChatView: React.FC<ChatViewProps> = ({ initialFolderId }) => {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string>(initialFolderId || '');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputPrompt, setInputPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingFolders, setLoadingFolders] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, loading]);

  // Cargar carpetas disponibles
  useEffect(() => {
    const load = async () => {
      try {
        setLoadingFolders(true);
        const data = await getFolders();
        setFolders(data);
        if (data.length > 0) {
          if (!selectedFolderId || !data.some((f) => f.id === selectedFolderId)) {
            setSelectedFolderId(data[0].id);
          }
        }
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : 'Error al cargar carpetas');
      } finally {
        setLoadingFolders(false);
      }
    };
    load();
  }, []);

  const handleSend = async (textToSend?: string) => {
    const text = (textToSend || inputPrompt).trim();
    if (!text || !selectedFolderId || loading) return;

    const userMessage: ChatMessage = { role: 'user', content: text };
    const updatedMessages = [...messages, userMessage];

    setMessages(updatedMessages);
    setInputPrompt('');
    setLoading(true);
    setErrorMsg(null);

    try {
      const historyPayload = messages.map((m) => ({ role: m.role, content: m.content }));
      const res = await sendFolderChatMessage(selectedFolderId, text, historyPayload);

      const assistantMessage: ChatMessage = {
        role: 'assistant',
        content: res.reply,
        sources: res.sources,
      };

      setMessages([...updatedMessages, assistantMessage]);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al consultar al asistente');
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleClearChat = () => {
    setMessages([]);
    setErrorMsg(null);
  };

  const renderFormattedText = (text: string) => {
    // Parser simple de markdown para negritas y saltos de línea
    const lines = text.split('\n');
    return lines.map((line, lIdx) => {
      // Reemplazar **texto** con <strong>
      const parts = line.split(/(\*\*.*?\*\*)/g);
      return (
        <div key={lIdx} className={line.trim().startsWith('●') || line.trim().startsWith('-') || line.trim().startsWith('•') ? 'ml-2 my-0.5' : 'my-1'}>
          {parts.map((p, pIdx) => {
            if (p.startsWith('**') && p.endsWith('**')) {
              return <strong key={pIdx} className="font-bold text-slate-900">{p.slice(2, -2)}</strong>;
            }
            return <span key={pIdx}>{p}</span>;
          })}
        </div>
      );
    });
  };

  const currentFolder = folders.find((f) => f.id === selectedFolderId);

  return (
    <div className="max-w-5xl mx-auto py-6 px-4 flex flex-col h-[calc(100vh-5rem)]">
      {/* Encabezado y Selector de Carpeta */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm mb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xl">💬</span>
            <h1 className="text-lg font-bold text-slate-900">Chatbot de Documentos</h1>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Consulta cualquier detalle, resumen o duda sobre tus presentaciones y PDFs con citas directas.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="folder-chat-select" className="text-xs font-semibold text-slate-600 whitespace-nowrap">
            Carpeta:
          </label>
          <select
            id="folder-chat-select"
            value={selectedFolderId}
            onChange={(e) => {
              setSelectedFolderId(e.target.value);
              setMessages([]); // reiniciar chat al cambiar de carpeta
            }}
            disabled={loadingFolders || folders.length === 0}
            className="px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 max-w-xs"
          >
            {folders.length === 0 ? (
              <option value="">(Sin carpetas)</option>
            ) : (
              folders.map((f) => (
                <option key={f.id} value={f.id}>
                  📁 {f.name}
                </option>
              ))
            )}
          </select>

          {messages.length > 0 && (
            <button
              onClick={handleClearChat}
              className="text-xs text-slate-400 hover:text-slate-600 px-2 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 transition"
              title="Limpiar conversación"
            >
              Limpiar
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl text-xs font-medium">
          {errorMsg}
        </div>
      )}

      {/* Área de Mensajes */}
      <div className="flex-1 bg-white border border-slate-200 rounded-2xl shadow-sm overflow-y-auto p-4 sm:p-6 space-y-4">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-400">
            <div className="w-16 h-16 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center text-3xl mb-4 shadow-sm">
              🤖
            </div>
            <h3 className="font-bold text-slate-800 text-base">
              ¿Qué deseas consultar sobre {currentFolder ? `"${currentFolder.name}"` : 'tus documentos'}?
            </h3>
            <p className="text-xs text-slate-500 mt-1 max-w-md">
              El asistente buscará en todas las diapositivas y páginas de la carpeta y te responderá citando los documentos y páginas exactos.
            </p>

            {/* Sugerencias rápidas */}
            <div className="mt-6 flex flex-wrap justify-center gap-2 max-w-lg">
              <button
                onClick={() => handleSend('¿Qué es un Sistema de Fabricación Flexible (FMS) y cuáles son sus ventajas?')}
                className="text-xs bg-slate-50 hover:bg-blue-50 hover:text-blue-700 text-slate-700 border border-slate-200 px-3 py-1.5 rounded-full transition"
              >
                💡 ¿Qué es un FMS y sus ventajas?
              </button>
              <button
                onClick={() => handleSend('¿Cuáles son los 3 niveles jerárquicos en la clasificación de procesos de manufactura?')}
                className="text-xs bg-slate-50 hover:bg-blue-50 hover:text-blue-700 text-slate-700 border border-slate-200 px-3 py-1.5 rounded-full transition"
              >
                💡 Clasificación de procesos de manufactura
              </button>
              <button
                onClick={() => handleSend('¿En qué consisten las 5S y cuáles son sus 5 etapas?')}
                className="text-xs bg-slate-50 hover:bg-blue-50 hover:text-blue-700 text-slate-700 border border-slate-200 px-3 py-1.5 rounded-full transition"
              >
                💡 Herramientas de manufactura 5S
              </button>
              <button
                onClick={() => handleSend('Haz un resumen de los puntos clave de esta presentación.')}
                className="text-xs bg-slate-50 hover:bg-blue-50 hover:text-blue-700 text-slate-700 border border-slate-200 px-3 py-1.5 rounded-full transition"
              >
                💡 Resumen de puntos clave
              </button>
            </div>
          </div>
        ) : (
          messages.map((msg, idx) => (
            <div
              key={idx}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-4 py-3 text-sm shadow-sm ${
                  msg.role === 'user'
                    ? 'bg-blue-600 text-white rounded-br-sm'
                    : 'bg-slate-50 text-slate-800 border border-slate-200 rounded-bl-sm leading-relaxed'
                }`}
              >
                {msg.role === 'assistant' ? renderFormattedText(msg.content) : msg.content}
              </div>

              {/* Fuentes citadas para respuestas del asistente */}
              {msg.role === 'assistant' && msg.sources && msg.sources.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5 max-w-[85%] sm:max-w-[75%]">
                  <span className="text-[11px] font-semibold text-slate-400 self-center mr-1">
                    Fuentes:
                  </span>
                  {msg.sources.map((s, sIdx) => (
                    <span
                      key={sIdx}
                      className="inline-flex items-center text-[10px] bg-slate-100 hover:bg-slate-200 text-slate-700 px-2 py-0.5 rounded-md border border-slate-200 font-medium transition"
                    >
                      📍 {s.document} ({s.label})
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))
        )}

        {loading && (
          <div className="flex items-center gap-2 text-slate-400 text-xs py-2">
            <span className="animate-spin text-base">⏳</span>
            <span>Buscando en diapositivas y generando respuesta detallada...</span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input de Mensaje */}
      <div className="mt-4 bg-white border border-slate-200 rounded-2xl p-2.5 shadow-sm flex items-end gap-2 focus-within:ring-2 focus-within:ring-blue-500 focus-within:border-transparent transition">
        <textarea
          value={inputPrompt}
          onChange={(e) => setInputPrompt(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={
            currentFolder
              ? `Pregunta sobre los documentos de "${currentFolder.name}"... (Presiona Enter para enviar)`
              : 'Selecciona una carpeta arriba para comenzar...'
          }
          rows={2}
          disabled={!selectedFolderId || loading}
          className="flex-1 bg-transparent resize-none border-none outline-none text-sm text-slate-800 placeholder-slate-400 px-2 py-1 max-h-32"
        />
        <button
          onClick={() => handleSend()}
          disabled={!inputPrompt.trim() || !selectedFolderId || loading}
          className="bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white font-medium px-4 py-2.5 rounded-xl text-xs sm:text-sm transition flex items-center gap-1.5 self-end"
        >
          <span>Enviar</span>
          <span>→</span>
        </button>
      </div>
    </div>
  );
};
