/* Kiểu dữ liệu sao từ app "Kịch bản fin" (src/types.ts), bỏ trường Firebase. */
export interface Project {
  id: string;
  title: string;
  topic: string;
  contentFocus: string;
  contentFocusPart1?: string;
  contentFocusPart2?: string;
  script: string;
  wordCount: number;
  targetMin: number;
  targetMax: number;
  systemInstruction?: string;
  customPrompt?: string;
  createdAt: string;
  updatedAt: string;
  tags?: string[];
  notes?: string;
  syncStatus?: 'synced' | 'local-only' | 'syncing' | 'error';
  isSaved?: boolean;
  userId?: string;
}

export interface Preset {
  id: string;
  title: string;
  topic: string;
  contentFocus: string;
  contentFocusPart1?: string;
  contentFocusPart2?: string;
  settingType: 'domestic' | 'workplace' | 'suburban';
  description: string;
}

export interface ArchetypePresence {
  protagonist: boolean;
  statusChaser: boolean;
  mentor: boolean;
  humanAnchor: boolean;
  details: {
    protagonistSnippet?: string;
    statusChaserSnippet?: string;
    mentorSnippet?: string;
    humanAnchorSnippet?: string;
  };
}

export interface LevelMarker {
  title: string;
  levelNumber: number | string;
  startIndex: number;
  wordCount: number;
  isComplete: boolean;
}

export interface TTSAuditedIssue {
  original: string;
  recommended: string;
  count: number;
  type: 'acronym' | 'currency' | 'number';
}
