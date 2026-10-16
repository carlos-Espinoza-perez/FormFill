import React, { useState, useEffect } from 'react';
import { getTokens, createToken, revokeToken } from '../api';
import type { ApiTokenItem, ApiTokenCreated } from '../types';

export const TokensView: React.FC = () => {
  const [tokens, setTokens] = useState<ApiTokenItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [tokenName, setTokenName] = useState('');
  const [createdToken, setCreatedToken] = useState<ApiTokenCreated | null>(null);
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchTokens = async () => {
    try {
      setLoading(true);
      setErrorMsg(null);
      const data = await getTokens();
      setTokens(data);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al cargar tokens');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTokens();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenName.trim()) return;

    try {
      setErrorMsg(null);
      const res = await createToken(tokenName.trim());
      setCreatedToken(res);
      setTokenName('');
      setCopied(false);
      await fetchTokens();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al crear token');
    }
  };

  const handleRevoke = async (tokenId: string, name: string) => {
    if (!window.confirm(`¿Seguro que deseas revocar el token "${name}"? La extensión que lo use dejará de funcionar inmediatamente.`)) {
      return;
    }

    try {
      setErrorMsg(null);
      await revokeToken(tokenId);
      await fetchTokens();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al revocar token');
    }
  };

  const handleCopy = () => {
    if (!createdToken) return;
    navigator.clipboard.writeText(createdToken.token);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  return (
    <div className="max-w-4xl mx-auto py-8 px-4">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Tokens de Acceso para la Extensión</h1>
        <p className="text-sm text-slate-500 mt-1">
          Genera tokens seguros para conectar tu navegador con el backend.
        </p>
      </div>

      {errorMsg && (
        <div className="mb-6 p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm font-medium">
          {errorMsg}
        </div>
      )}

      {/* Banner de token recién creado */}
      {createdToken && (
        <div className="mb-8 p-6 bg-emerald-50 border-2 border-emerald-300 rounded-2xl shadow-sm">
          <div className="flex items-center gap-2 text-emerald-800 font-bold text-base mb-1">
            <span>🔑</span> Token creado exitosamente para "{createdToken.name}"
          </div>
          <p className="text-xs text-emerald-700 mb-3">
            Guarda este token ahora en un lugar seguro o pégalo directamente en las opciones de la extensión.
            <strong> Por seguridad, no volverá a mostrarse.</strong>
          </p>
          <div className="flex items-center gap-2 bg-white p-2.5 rounded-xl border border-emerald-300">
            <code className="text-xs sm:text-sm font-mono text-slate-800 flex-1 select-all break-all">
              {createdToken.token}
            </code>
            <button
              onClick={handleCopy}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                copied
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
              }`}
            >
              {copied ? '✓ ¡Copiado!' : 'Copiar'}
            </button>
          </div>
        </div>
      )}

      {/* Formulario de Creación de Token */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm mb-8">
        <h3 className="font-bold text-slate-900 text-sm mb-3">Crear nuevo token</h3>
        <form onSubmit={handleCreate} className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={tokenName}
            onChange={(e) => setTokenName(e.target.value)}
            placeholder="Nombre identificador (ej. Firefox Móvil, Chrome Oficina...)"
            required
            className="flex-1 px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            type="submit"
            className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-xl text-sm transition shadow-sm"
          >
            Generar Token
          </button>
        </form>
      </div>

      {/* Tabla de Tokens */}
      {loading ? (
        <div className="text-center py-12 text-slate-400">Cargando tokens...</div>
      ) : tokens.length === 0 ? (
        <div className="text-center py-12 bg-white rounded-2xl border border-slate-200 p-8">
          <p className="text-sm text-slate-500">No tienes tokens creados todavía.</p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-600">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-6 py-3.5">Nombre</th>
                  <th className="px-6 py-3.5">Creado</th>
                  <th className="px-6 py-3.5">Último uso</th>
                  <th className="px-6 py-3.5">Estado</th>
                  <th className="px-6 py-3.5 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tokens.map((tok) => {
                  const isRevoked = !!tok.revoked_at;
                  return (
                    <tr key={tok.id} className="hover:bg-slate-50/80 transition">
                      <td className="px-6 py-4 font-semibold text-slate-900">{tok.name}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-xs">
                        {new Date(tok.created_at).toLocaleDateString('es-ES')}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-xs">
                        {tok.last_used_at
                          ? new Date(tok.last_used_at).toLocaleString('es-ES')
                          : 'Nunca'}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        {isRevoked ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-800">
                            Revocado
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
                            Activo
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right">
                        {!isRevoked && (
                          <button
                            onClick={() => handleRevoke(tok.id, tok.name)}
                            className="text-xs font-semibold text-red-600 hover:text-red-800"
                          >
                            Revocar
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
