export interface Folder {
  id: string;
  name: string;
  created_at: string;
}

export type DocumentStatus = 'pending' | 'processing' | 'ready' | 'error';

export interface DocumentItem {
  id: string;
  folder_id: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  status: DocumentStatus;
  error_message?: string | null;
  unit_count?: number | null;
  created_at: string;
}

export interface ProfileField {
  key: string;
  value: string;
}

export interface ApiTokenItem {
  id: string;
  name: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export interface ApiTokenCreated {
  id: string;
  name: string;
  token: string;
}

export interface SourceRef {
  document: string;
  label: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  sources?: SourceRef[];
}

export interface ChatResponse {
  reply: string;
  sources: SourceRef[];
}
