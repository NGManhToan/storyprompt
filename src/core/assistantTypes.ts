import type { QaIssue, QaReport } from "./qa.js";

/** Kiểu dữ liệu chung giữa server trợ lý AI và giao diện. */

export type ChatTurn = { role: "user" | "assistant"; text: string };

export type AssistantSnapshot = {
  fileName: string;
  scenes: { sceneId: string; title: string; source: string }[];
  results: { sceneId: string; status: string; title: string; environment: string; prompt: string; visibleCast: string[]; sourceAnchor: string }[];
  knownNames: string[];
  /** Ảnh nhân vật đang có trên máy (flow-cache/refs). */
  refs: string[];
  flow?: { quotaLeft?: number; jobId?: string; jobStatus?: string; pending?: number };
};

export type EditItem = {
  sceneId: string;
  before: string;
  after: string;
  castBefore: string[];
  castAfter: string[];
  issues: QaIssue[];
};

export type EditProposal = { kind: "edits"; id: string; summary: string; edits: EditItem[]; dropped: string[] };
export type RunProposal = {
  kind: "fullRun";
  id: string;
  characters: string[];
  totalScenes: number;
  withPrompt: number;
  needPrompts: number;
  /** Số ảnh Flow sẽ tạo (mỗi cảnh có prompt 1 ảnh). */
  imageCount: number;
  missingRefs: string[];
  quotaLeft?: number;
  note: string;
};
export type RedoProposal = { kind: "redo"; id: string; sceneId: string; before: string; after: string; visibleCast: string[]; instruction: string; issues: QaIssue[] };
export type QaProposal = { kind: "qa"; id: string; report: QaReport; from?: string; to?: string };
/** Phân cảnh 2–4 shot cho một khoảng cảnh: thẻ cho xem trước, chỉ tạo shot khi bấm, chỉ lưu khi bấm Áp dụng. */
export type ShotsProposal = { kind: "shots"; id: string; sceneIds: string[]; count: 2 | 3 | 4 | "auto"; estimatedImages: number; currentImages: number };
/** Mở xưởng Kịch bản với chủ đề/nội dung điền sẵn và một việc cần làm (viết, mở rộng, sửa phát âm). */
export type ScriptProposal = { kind: "script"; id: string; action: "write" | "expand" | "phonetics"; topic: string; contentFocus: string; note: string };
export type Proposal = EditProposal | RunProposal | RedoProposal | QaProposal | ShotsProposal | ScriptProposal;

export type AssistantStats = { calls: number; ms: number; inputTokens: number; outputTokens: number; model: string; tools: string[] };
export type AssistantReply = { reply: string; proposals: Proposal[]; stats: AssistantStats };
