import React from 'react';
import { supabase } from '../supabase';

export type NavTab = 'folders' | 'chat' | 'tutor' | 'profile' | 'tokens';

interface NavbarProps {
  currentTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  userEmail?: string;
  onLogout: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentTab,
  onTabChange,
  userEmail,
  onLogout,
}) => {
  const handleLogoutClick = async () => {
    await supabase.auth.signOut();
    onLogout();
  };

  return (
    <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
      <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
        <div className="flex items-center space-x-8">
          <div className="flex items-center space-x-3 cursor-pointer" onClick={() => onTabChange('folders')}>
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white font-bold flex items-center justify-center text-sm shadow-sm shadow-blue-500/30">
              FF
            </div>
            <span className="font-bold text-slate-900 tracking-tight text-lg">FormFill AI</span>
          </div>

          <nav className="hidden sm:flex space-x-1">
            <button
              onClick={() => onTabChange('folders')}
              className={`px-3.5 py-2 rounded-lg text-sm font-medium transition ${
                currentTab === 'folders'
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              Carpetas y Documentos
            </button>
            <button
              onClick={() => onTabChange('chat')}
              className={`px-3.5 py-2 rounded-lg text-sm font-medium transition ${
                currentTab === 'chat'
                  ? 'bg-blue-50 text-blue-700 font-semibold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              💬 Chat Asistente
            </button>
            <button
              onClick={() => onTabChange('tutor')}
              className={`px-3.5 py-2 rounded-lg text-sm font-medium transition ${
                currentTab === 'tutor'
                  ? 'bg-blue-50 text-blue-700 font-semibold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              🎙️ Profesor IA
            </button>
            <button
              onClick={() => onTabChange('profile')}
              className={`px-3.5 py-2 rounded-lg text-sm font-medium transition ${
                currentTab === 'profile'
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              Perfil Personal
            </button>
            <button
              onClick={() => onTabChange('tokens')}
              className={`px-3.5 py-2 rounded-lg text-sm font-medium transition ${
                currentTab === 'tokens'
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              Tokens de API
            </button>
          </nav>
        </div>

        <div className="flex items-center space-x-4">
          {userEmail && (
            <span className="hidden md:inline text-xs font-medium text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full border border-slate-200">
              {userEmail}
            </span>
          )}
          <button
            onClick={handleLogoutClick}
            className="text-xs font-semibold text-slate-600 hover:text-red-600 py-1.5 px-3 rounded-lg border border-slate-200 hover:border-red-200 hover:bg-red-50 transition"
          >
            Cerrar sesión
          </button>
        </div>
      </div>

      {/* Navegación móvil */}
      <div className="sm:hidden border-t border-slate-100 px-4 py-2 flex justify-around bg-slate-50">
        <button
          onClick={() => onTabChange('folders')}
          className={`text-xs font-medium px-2 py-1 rounded ${currentTab === 'folders' ? 'text-blue-600 font-bold' : 'text-slate-600'}`}
        >
          Carpetas
        </button>
        <button
          onClick={() => onTabChange('chat')}
          className={`text-xs font-medium px-2 py-1 rounded ${currentTab === 'chat' ? 'text-blue-600 font-bold' : 'text-slate-600'}`}
        >
          Chat
        </button>
        <button
          onClick={() => onTabChange('tutor')}
          className={`text-xs font-medium px-2 py-1 rounded ${currentTab === 'tutor' ? 'text-blue-600 font-bold' : 'text-slate-600'}`}
        >
          Profesor
        </button>
        <button
          onClick={() => onTabChange('profile')}
          className={`text-xs font-medium px-2 py-1 rounded ${currentTab === 'profile' ? 'text-blue-600 font-bold' : 'text-slate-600'}`}
        >
          Perfil
        </button>
        <button
          onClick={() => onTabChange('tokens')}
          className={`text-xs font-medium px-2 py-1 rounded ${currentTab === 'tokens' ? 'text-blue-600 font-bold' : 'text-slate-600'}`}
        >
          Tokens
        </button>
      </div>
    </header>
  );
};
