/* Sao nguyên văn từ app "Kịch bản fin" (src/utils/textSplitter.ts). */
/**
 * Intelligent Content Focus Splitter
 * Automatically divides user-provided single-box Content Focus into:
 * - Part 1: Movement 1 & Movement 2 (The Trigger & Contractual Domino Effect)
 * - Part 2: Movement 3 & Movement 4 + Outro (The Compounding Foundation, Crossover & Sovereign Exit)
 */

export interface SplitResult {
  part1: string;
  part2: string;
  method: 'explicit_marker' | 'numbered_sections' | 'bullet_points' | 'paragraphs' | 'sentences';
  markerFound?: string;
}

export function autoSplitContentFocus(text: string): SplitResult {
  const trimmed = (text || '').trim();
  if (!trimmed) {
    return { part1: '', part2: '', method: 'sentences' };
  }

  // 1. Explicit Marker Match for Movement 3, Part 2, Crossover, Compounding, Afternoon, etc.
  const explicitMarkerRegex = /(?:^|\n)(?:[-=_*]{3,}|\s*|#+\s*)?(?:(?:\*{1,2}|_{1,2})?\s*(?:Movement\s*[34]|Mov\s*[34]|Phần\s*[234]|Part\s*[234]|Giai\s*đoạn\s*[234]|GĐ\s*[234]|Bước\s*[34]|Crossover(?:\s*Milestone)?|Hồi\s*tưởng|Quá\s*trình\s*tích\s*lũy|Lịch\s*sử\s*tích\s*lũy|Giai\s*đoạn\s*tích\s*lũy|Buổi\s*chiều|Late\s*afternoon|Sovereign\s*Exit|Kiểm\s*toán\s*(?:runway|ngân\s*sách)|Rời\s*đi|Thoát\s*ly)\b(?:\*{1,2}|_{1,2})?\s*[:\-–—]?)/i;

  const match = explicitMarkerRegex.exec(trimmed);
  if (match && match.index > 30) {
    const splitIndex = match.index;
    const p1 = trimmed.slice(0, splitIndex).trim();
    const p2 = trimmed.slice(splitIndex).trim();
    if (p1.length >= 20 && p2.length >= 20) {
      return {
        part1: p1,
        part2: p2,
        method: 'explicit_marker',
        markerFound: match[0].trim(),
      };
    }
  }

  // 2. Check for divider lines (--- or === or ***)
  const dividerRegex = /(?:^|\n)\s*[-=_*]{3,}\s*(?:\n|$)/;
  const dividerMatch = dividerRegex.exec(trimmed);
  if (dividerMatch && dividerMatch.index > 30) {
    const splitIndex = dividerMatch.index;
    const p1 = trimmed.slice(0, splitIndex).trim();
    const p2 = trimmed.slice(splitIndex + dividerMatch[0].length).trim();
    if (p1.length >= 20 && p2.length >= 20) {
      return {
        part1: p1,
        part2: p2,
        method: 'explicit_marker',
        markerFound: '---',
      };
    }
  }

  // 3. Check for 4 distinct numbered sections or bullets (1., 2., 3., 4.)
  const numberedSections = trimmed.split(/(?:^|\n)(?=[0-9]+[\.\)]|\b(?:Mục|Bước|Giai đoạn)\s*[0-9]+[:\.\)])/i);
  if (numberedSections.length >= 4) {
    const p1 = numberedSections.slice(0, 3).join('\n').trim();
    const p2 = numberedSections.slice(3).join('\n').trim();
    if (p1 && p2) {
      return {
        part1: p1,
        part2: p2,
        method: 'numbered_sections',
      };
    }
  }

  // 4. Check for bullet points (at least 4 bullets)
  const bulletLines = trimmed.split(/\n(?=[-*•–]\s+)/);
  if (bulletLines.length >= 4) {
    const mid = Math.ceil(bulletLines.length / 2);
    const p1 = bulletLines.slice(0, mid).join('\n').trim();
    const p2 = bulletLines.slice(mid).join('\n').trim();
    return {
      part1: p1,
      part2: p2,
      method: 'bullet_points',
    };
  }

  // 5. Check for multiple distinct paragraphs
  const paragraphs = trimmed
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (paragraphs.length >= 2) {
    const mid = Math.ceil(paragraphs.length / 2);
    const p1 = paragraphs.slice(0, mid).join('\n\n');
    const p2 = paragraphs.slice(mid).join('\n\n');
    return {
      part1: p1,
      part2: p2,
      method: 'paragraphs',
    };
  }

  // 6. Sentence-level split near middle
  const sentences = trimmed.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) || [trimmed];
  if (sentences.length >= 2) {
    const mid = Math.ceil(sentences.length / 2);
    const p1 = sentences.slice(0, mid).join('').trim();
    const p2 = sentences.slice(mid).join('').trim();
    return {
      part1: p1,
      part2: p2,
      method: 'sentences',
    };
  }

  // Fallback: full text for both parts
  return {
    part1: trimmed,
    part2: trimmed,
    method: 'sentences',
  };
}
