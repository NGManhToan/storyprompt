/* Sao nguyên văn từ app "Kịch bản fin" (src/utils/textAnalysis.ts). */
import type { LevelMarker, TTSAuditedIssue, ArchetypePresence } from './types.js';
import { TTS_PHONETIC_RULES } from './defaults.js';

export function countWords(text: string): number {
  if (!text) return 0;
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).length;
}

export function countCharacters(text: string): number {
  if (!text) return 0;
  return text.length;
}

export function estimateSpokenDuration(wordCount: number, wpm: number = 128): { minutes: number; seconds: number; formatted: string } {
  const totalSeconds = Math.round((wordCount / wpm) * 60);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return {
    minutes,
    seconds,
    formatted: `${minutes}m ${seconds.toString().padStart(2, '0')}s`,
  };
}

export function parseLevels(script: string): LevelMarker[] {
  if (!script) return [];

  const markers: LevelMarker[] = [];
  const lines = script.split('\n');

  // Patterns for headers (Legacy Level 1-7 or New 4 Movements with [delay=0.8s])
  const prologuePattern = /^\s*PROLOGUE\b/i;
  const levelPattern = /^\s*Level\s+(one|two|three|four|five|six|seven|1|2|3|4|5|6|7)\b/i;
  const movementPattern = /^\s*Movement\s+(one|two|three|four|1|2|3|4)\b/i;
  const delayTitlePattern = /^([a-z0-9\s,'"-]+)\.\[delay=0\.8s\]$/i;

  let currentTitle = '';
  let currentLevelNum: string | number = '';
  let currentStartIndex = 0;
  let currentLines: string[] = [];

  const flush = () => {
    if (currentTitle) {
      const sectionText = currentLines.join('\n');
      const wCount = countWords(sectionText);
      markers.push({
        title: currentTitle,
        levelNumber: currentLevelNum,
        startIndex: currentStartIndex,
        wordCount: wCount,
        isComplete: wCount >= 200,
      });
    }
  };

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (prologuePattern.test(trimmed)) {
      flush();
      currentTitle = 'PROLOGUE';
      currentLevelNum = 'P';
      currentStartIndex = index;
      currentLines = [];
    } else if (movementPattern.test(trimmed)) {
      flush();
      currentTitle = trimmed;
      const match = trimmed.match(/Movement\s+(one|two|three|four|1|2|3|4)/i);
      currentLevelNum = match ? match[1] : markers.length + 1;
      currentStartIndex = index;
      currentLines = [];
    } else if (delayTitlePattern.test(trimmed)) {
      flush();
      currentTitle = trimmed;
      currentLevelNum = markers.length + 1;
      currentStartIndex = index;
      currentLines = [];
    } else if (levelPattern.test(trimmed)) {
      flush();
      currentTitle = trimmed;
      const match = trimmed.match(/Level\s+(one|two|three|four|five|six|seven|1|2|3|4|5|6|7)/i);
      currentLevelNum = match ? match[1] : markers.length + 1;
      currentStartIndex = index;
      currentLines = [];
    } else {
      currentLines.push(line);
    }
  });

  flush();
  return markers;
}

export function auditPhoneticTTS(script: string): TTSAuditedIssue[] {
  if (!script) return [];

  const issues: TTSAuditedIssue[] = [];

  TTS_PHONETIC_RULES.forEach((rule) => {
    const matches = script.match(rule.pattern);
    if (matches && matches.length > 0) {
      issues.push({
        original: matches[0],
        recommended: rule.replacement,
        count: matches.length,
        type: 'acronym',
      });
    }
  });

  // Check raw currency symbols with digits (e.g. $500, $10,000)
  const currencyMatches = script.match(/\$[\d,]+(\.\d+)?/g);
  if (currencyMatches && currencyMatches.length > 0) {
    const unique = Array.from(new Set(currencyMatches));
    unique.slice(0, 5).forEach((val) => {
      issues.push({
        original: val,
        recommended: 'spell out in words (e.g., eight hundred dollars)',
        count: currencyMatches.filter((m) => m === val).length,
        type: 'currency',
      });
    });
  }

  // Check raw digits like 84-month or 4%
  const percentageMatches = script.match(/\b\d+(\.\d+)?%/g);
  if (percentageMatches && percentageMatches.length > 0) {
    const unique = Array.from(new Set(percentageMatches));
    unique.slice(0, 3).forEach((val) => {
      issues.push({
        original: val,
        recommended: 'spell out (e.g., nine point four percent)',
        count: percentageMatches.filter((m) => m === val).length,
        type: 'number',
      });
    });
  }

  return issues;
}

export function applyAutoPhoneticFixes(script: string): string {
  let fixed = script;
  TTS_PHONETIC_RULES.forEach((rule) => {
    fixed = fixed.replace(rule.pattern, rule.replacement);
  });
  return fixed;
}

export function analyzeArchetypes(script: string): ArchetypePresence {
  if (!script) {
    return {
      protagonist: false,
      statusChaser: false,
      mentor: false,
      humanAnchor: false,
      details: {},
    };
  }

  const lower = script.toLowerCase();

  // Protagonist (You / Your second person)
  const hasProtagonist = /\byou\b|\byour\b|\byourself\b/i.test(lower);

  // Status Chaser (Peer/Relative, financed vehicle, payment, bragging)
  const hasStatusChaser =
    /brother-in-law|cousin|coworker|neighbor|peer|status|lease|es-you-vee|financed|eighty-four-month|sixty-month|luxury|mock|smirk/i.test(
      lower
    );

  // Mentor (older, veteran, advice, boss, seasoned, mechanic, craftsman, rule)
  const hasMentor =
    /mentor|veteran|older|retired|foreman|seasoned|daylight|register|rule|advice|said|whispered/i.test(lower);

  // Human Anchor (partner, friend, diner, meal, coffee, wife, husband, anchor, sanity, spreadsheet)
  const hasHumanAnchor =
    /anchor|partner|diner|counter|coffee|sandwich|warm food|sanity|balance|wife|husband|friend|laugh|kitchen table/i.test(
      lower
    );

  return {
    protagonist: hasProtagonist,
    statusChaser: hasStatusChaser,
    mentor: hasMentor,
    humanAnchor: hasHumanAnchor,
    details: {},
  };
}
