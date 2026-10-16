export type QuestionType =
  | 'short_text'
  | 'paragraph'
  | 'multiple_choice'
  | 'checkboxes'
  | 'dropdown'
  | 'linear_scale'
  | 'date'
  | 'time'
  | 'grid_single'
  | 'grid_multi'
  | 'file_upload'
  | 'unknown';

export interface ScaleConfig {
  min: number;
  max: number;
  min_label?: string;
  max_label?: string;
}

export interface GridConfig {
  rows: string[];
  columns: string[];
}

export interface Question {
  id: string; // Estable dentro de la página (ej. `q_${index}_${hash}`)
  type: QuestionType;
  title: string;
  description?: string;
  required: boolean;
  options?: string[];
  has_other_option?: boolean;
  scale?: ScaleConfig;
  grid?: GridConfig;
}

export type AnswerValue =
  | string
  | string[]
  | Record<string, string | string[]>
  | null;

export interface SourceRef {
  document: string;
  label: string;
}

export interface Answer {
  question_id: string;
  value: AnswerValue;
  confidence: number; // 0 a 1
  sources: SourceRef[];
  note?: string;
}

export interface AnswerResponse {
  answers: Answer[];
}

export interface FillResult {
  question_id: string;
  status: 'filled' | 'skipped' | 'failed';
  message?: string;
}

export interface FolderSummary {
  id: string;
  name: string;
  ready_documents: number;
}
