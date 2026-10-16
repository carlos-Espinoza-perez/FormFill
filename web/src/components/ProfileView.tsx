import React, { useState, useEffect } from 'react';
import { getProfile, updateProfile } from '../api';
import type { ProfileField } from '../types';

const INITIAL_SUGGESTIONS: ProfileField[] = [
  { key: 'nombre_completo', value: '' },
  { key: 'correo_electronico', value: '' },
  { key: 'telefono', value: '' },
  { key: 'universidad', value: '' },
  { key: 'carrera', value: '' },
  { key: 'ano_o_semestre', value: '' },
];

export const ProfileView: React.FC = () => {
  const [fields, setFields] = useState<ProfileField[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const fetchProfile = async () => {
    try {
      setLoading(true);
      setErrorMsg(null);
      const data = await getProfile();
      if (data.length === 0) {
        setFields(INITIAL_SUGGESTIONS);
      } else {
        setFields(data);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al cargar el perfil');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProfile();
  }, []);

  const handleFieldChange = (index: number, keyOrValue: 'key' | 'value', text: string) => {
    const updated = [...fields];
    updated[index] = { ...updated[index], [keyOrValue]: text };
    setFields(updated);
  };

  const handleAddField = () => {
    setFields([...fields, { key: '', value: '' }]);
  };

  const handleRemoveField = (index: number) => {
    setFields(fields.filter((_, i) => i !== index));
  };

  const handleSave = async () => {
    try {
      setSaving(true);
      setErrorMsg(null);
      setSuccessMsg(null);

      // Filtrar campos donde la clave no esté vacía
      const validFields = fields
        .map((f) => ({ key: f.key.trim(), value: f.value.trim() }))
        .filter((f) => f.key.length > 0);

      await updateProfile(validFields);
      setFields(validFields);
      setSuccessMsg('Perfil guardado correctamente.');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al guardar perfil');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto py-8 px-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Perfil de Datos Personales</h1>
          <p className="text-sm text-slate-500 mt-1">
            Información personal utilizada para autocompletar formularios de registro.
          </p>
        </div>
        <button
          onClick={handleSave}
          disabled={saving}
          className="inline-flex items-center justify-center px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-xl text-sm transition shadow-sm disabled:opacity-50"
        >
          {saving ? 'Guardando...' : 'Guardar Cambios'}
        </button>
      </div>

      {/* Aviso de Privacidad Obligatorio */}
      <div className="mb-6 p-4 bg-amber-50 border border-amber-200 text-amber-800 rounded-2xl text-xs sm:text-sm flex items-start gap-3">
        <span className="text-lg">⚠️</span>
        <div>
          <p className="font-semibold">Aviso sobre privacidad y uso de datos:</p>
          <p className="mt-0.5 text-amber-700">
            Estos datos se envían al proveedor de IA (OpenAI) únicamente como contexto estructurado cuando un formulario solicita campos de registro personal. No incluyas datos sensibles confidenciales ni de terceros.
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="mb-6 p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm font-medium">
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div className="mb-6 p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-sm font-medium">
          {successMsg}
        </div>
      )}

      {loading ? (
        <div className="text-center py-12 text-slate-400">Cargando perfil...</div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
          <div className="space-y-3">
            <div className="hidden sm:grid sm:grid-cols-12 gap-3 text-xs font-semibold text-slate-500 uppercase tracking-wider pb-2 border-b border-slate-100">
              <div className="col-span-5">Clave / Campo</div>
              <div className="col-span-6">Valor asociado</div>
              <div className="col-span-1 text-center">Acción</div>
            </div>

            {fields.map((field, idx) => (
              <div key={idx} className="flex flex-col sm:grid sm:grid-cols-12 gap-2 sm:gap-3 items-center">
                <div className="w-full sm:col-span-5">
                  <input
                    type="text"
                    value={field.key}
                    onChange={(e) => handleFieldChange(idx, 'key', e.target.value)}
                    placeholder="clave_campo (ej. correo)"
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="w-full sm:col-span-6">
                  <input
                    type="text"
                    value={field.value}
                    onChange={(e) => handleFieldChange(idx, 'value', e.target.value)}
                    placeholder="Valor (ej. juan@gmail.com)"
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="w-full sm:col-span-1 flex justify-end sm:justify-center">
                  <button
                    onClick={() => handleRemoveField(idx)}
                    className="text-xs text-red-500 hover:text-red-700 py-1 px-2 rounded-lg hover:bg-red-50 transition"
                    title="Eliminar fila"
                  >
                    🗑️
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100 flex justify-between items-center">
            <button
              onClick={handleAddField}
              className="text-xs font-semibold text-blue-600 hover:text-blue-800 transition py-1.5 px-3 rounded-lg hover:bg-blue-50"
            >
              + Agregar otro campo
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-xl text-sm transition shadow-sm disabled:opacity-50"
            >
              {saving ? 'Guardando...' : 'Guardar'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
