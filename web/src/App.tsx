import React, { useState, useEffect } from 'react';
import { supabase } from './supabase';
import { Login } from './components/Login';
import { Navbar, type NavTab } from './components/Navbar';
import { FoldersView } from './components/FoldersView';
import { FolderDetailView } from './components/FolderDetailView';
import { ProfileView } from './components/ProfileView';
import { TokensView } from './components/TokensView';
import { ChatView } from './components/ChatView';
import { VoiceTutorView } from './components/VoiceTutorView';
import type { Folder } from './types';

export const App: React.FC = () => {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [userEmail, setUserEmail] = useState<string | undefined>();
  const [currentTab, setCurrentTab] = useState<NavTab>('folders');
  const [selectedFolder, setSelectedFolder] = useState<Folder | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setIsAuthenticated(!!session);
      setUserEmail(session?.user?.email);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setIsAuthenticated(!!session);
      setUserEmail(session?.user?.email);
    });

    return () => subscription.unsubscribe();
  }, []);

  if (isAuthenticated === null) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-400">
        Cargando FormFill AI...
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Login onSuccess={() => setIsAuthenticated(true)} />;
  }

  const handleTabChange = (tab: NavTab) => {
    setCurrentTab(tab);
    if (tab !== 'chat') {
      setSelectedFolder(null); // Regresar a la lista de carpetas si navegamos
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <Navbar
        currentTab={currentTab}
        onTabChange={handleTabChange}
        userEmail={userEmail}
        onLogout={() => setIsAuthenticated(false)}
      />

      <main className="flex-1">
        {currentTab === 'folders' && (
          selectedFolder ? (
            <FolderDetailView
              folder={selectedFolder}
              onBack={() => setSelectedFolder(null)}
            />
          ) : (
            <FoldersView onSelectFolder={(f) => setSelectedFolder(f)} />
          )
        )}

        {currentTab === 'chat' && (
          <ChatView initialFolderId={selectedFolder?.id} />
        )}

        {currentTab === 'tutor' && (
          <VoiceTutorView initialFolderId={selectedFolder?.id} />
        )}

        {currentTab === 'profile' && <ProfileView />}

        {currentTab === 'tokens' && <TokensView />}
      </main>
    </div>
  );
};

export default App;
