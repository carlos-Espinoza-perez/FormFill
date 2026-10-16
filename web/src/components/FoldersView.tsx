import React, { useState, useEffect } from 'react';
import { getFolders, createFolder, updateFolder, deleteFolder } from '../api';
import type { Folder } from '../types';

interface FoldersViewProps {
  onSelectFolder: (folder: Folder) => void;
}

export const FoldersView: React.FC<FoldersViewProps> = ({ onSelectFolder }) => {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Estados para creación y edición
  const [newFolderName, setNewFolderName] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [editingFolder, setEditingFolder] = useState<Folder | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deletingFolder, setDeletingFolder] = useState<Folder | null>(null);

  const fetchFolders = async () => {
    try {
      setLoading(true);
      setErrorMsg(null);
      const data = await getFolders();
      setFolders(data);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al cargar carpetas');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchFolders();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    try {
      setErrorMsg(null);
      await createFolder(newFolderName.trim());
      setNewFolderName('');
      setIsCreating(false);
      await fetchFolders();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al crear carpeta');
    }
  };

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFolder || !renameValue.trim()) return;
    try {
      setErrorMsg(null);
      await updateFolder(editingFolder.id, renameValue.trim());
      setEditingFolder(null);
      await fetchFolders();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al renombrar carpeta');
    }
  };

  const handleDelete = async () => {
    if (!deletingFolder) return;
    try {
      setErrorMsg(null);
      await deleteFolder(deletingFolder.id);
      setDeletingFolder(null);
      await fetchFolders();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al eliminar carpeta');
    }
  };

  return (
    <div className="max-w-5xl mx-auto py-8 px-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Carpetas de Conocimiento</h1>
          <p className="text-sm text-slate-500 mt-1">
            Organiza tus documentos temáticos para usarlos como referencia en la extensión.
          </p>
        </div>
        <button
          onClick={() => setIsCreating(true)}
          className="inline-flex items-center justify-center px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-xl text-sm transition shadow-sm"
        >
          + Nueva Carpeta
        </button>
      </div>

      {errorMsg && (
        <div className="mb-6 p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm font-medium">
          {errorMsg}
        </div>
      )}

      {/* Modal / Formulario de Creación */}
      {isCreating && (
        <div className="mb-6 p-4 bg-white border border-slate-200 rounded-2xl shadow-sm">
          <form onSubmit={handleCreate} className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Nombre de la carpeta (ej. Biología Tema 3, CV y Experiencia...)"
              className="flex-1 px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              autoFocus
            />
            <div className="flex gap-2">
              <button
                type="submit"
                className="px-4 py-2 bg-blue-600 text-white font-medium rounded-xl text-sm hover:bg-blue-700"
              >
                Crear
              </button>
              <button
                type="button"
                onClick={() => setIsCreating(false)}
                className="px-4 py-2 bg-slate-100 text-slate-700 font-medium rounded-xl text-sm hover:bg-slate-200"
              >
                Cancelar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Listado de carpetas */}
      {loading ? (
        <div className="text-center py-16 text-slate-400">Cargando carpetas...</div>
      ) : folders.length === 0 ? (
        <div className="text-center py-16 bg-white border border-dashed border-slate-300 rounded-2xl p-8">
          <div className="text-4xl mb-3">📁</div>
          <h3 className="font-semibold text-slate-800 text-base">No tienes carpetas creadas</h3>
          <p className="text-sm text-slate-500 mt-1 max-w-sm mx-auto">
            Crea tu primera carpeta para comenzar a subir presentaciones, apuntes o documentos.
          </p>
          <button
            onClick={() => setIsCreating(true)}
            className="mt-4 px-4 py-2 bg-blue-600 text-white font-medium rounded-xl text-sm hover:bg-blue-700"
          >
            Crear carpeta
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {folders.map((folder) => (
            <div
              key={folder.id}
              className="bg-white border border-slate-200 hover:border-blue-400 rounded-2xl p-5 transition shadow-sm hover:shadow group flex flex-col justify-between"
            >
              <div
                onClick={() => onSelectFolder(folder)}
                className="cursor-pointer"
              >
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center text-xl mb-3 group-hover:scale-105 transition">
                  📁
                </div>
                <h3 className="font-bold text-slate-900 text-base group-hover:text-blue-600 transition">
                  {folder.name}
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Creada el {new Date(folder.created_at).toLocaleDateString('es-ES')}
                </p>
              </div>

              <div className="flex items-center justify-between border-t border-slate-100 pt-3 mt-4">
                <button
                  onClick={() => onSelectFolder(folder)}
                  className="text-xs font-semibold text-blue-600 hover:underline"
                >
                  Abrir carpeta →
                </button>
                <div className="flex space-x-2">
                  <button
                    onClick={() => {
                      setEditingFolder(folder);
                      setRenameValue(folder.name);
                    }}
                    className="text-xs text-slate-500 hover:text-slate-800 p-1"
                    title="Renombrar"
                  >
                    ✏️
                  </button>
                  <button
                    onClick={() => setDeletingFolder(folder)}
                    className="text-xs text-slate-500 hover:text-red-600 p-1"
                    title="Eliminar"
                  >
                    🗑️
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal de Renombrar */}
      {editingFolder && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-xl border border-slate-200">
            <h3 className="font-bold text-slate-900 text-lg mb-4">Renombrar Carpeta</h3>
            <form onSubmit={handleRename}>
              <input
                type="text"
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 mb-4"
                autoFocus
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingFolder(null)}
                  className="px-4 py-2 bg-slate-100 text-slate-700 font-medium rounded-xl text-sm hover:bg-slate-200"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 text-white font-medium rounded-xl text-sm hover:bg-blue-700"
                >
                  Guardar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Confirmación de Eliminación */}
      {deletingFolder && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200">
            <h3 className="font-bold text-slate-900 text-lg mb-2">¿Eliminar carpeta?</h3>
            <p className="text-sm text-slate-600 mb-6">
              Esta acción borrará la carpeta <strong>"{deletingFolder.name}"</strong> y eliminará de forma permanente todos sus documentos asociados, fragmentos de búsqueda y archivos almacenados.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingFolder(null)}
                className="px-4 py-2 bg-slate-100 text-slate-700 font-medium rounded-xl text-sm hover:bg-slate-200"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleDelete}
                className="px-4 py-2 bg-red-600 text-white font-medium rounded-xl text-sm hover:bg-red-700"
              >
                Eliminar definitivamente
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
