/* Sao từ app "Kịch bản fin" (src/utils/findReplace.tsx), bỏ phần vẽ JSX. */

// Regex nhận diện mọi dạng thẻ delay/pause/break trong kịch bản:
// - Dạng ngoặc vuông: [delay=2s], [delay: 1.5s], [delay 2s], [delay=0.8s], [delay], [pause=1s], [break=500ms]...
// - Dạng thẻ XML/HTML: <delay=2s>, <delay time="2s"/>, <delay: 2s>, </delay>, <pause=1s>, <break time="1s"/>...
// - Dạng ngoặc nhọn: {delay=2s}, {delay: 1.5s}, {pause=1s}...
// - Dạng ngoặc đơn: (delay=2s), (delay: 1.5s), (pause 1s)...
export const DELAY_TAG_REGEX = /(?:\[\s*(?:delay|pause|break)[\s\S]*?\]|<\s*\/?\s*(?:delay|pause|break)[\s\S]*?>|\{\s*(?:delay|pause|break)[\s\S]*?\}|\(\s*(?:delay|pause|break)[\s\S]*?\))/gi;

export interface StripDelayResult {
  cleanText: string;
  removedCount: number;
}

/**
 * Loại bỏ toàn bộ thẻ delay (cả do hệ thống tự sinh và người dùng tự gõ) khỏi văn bản kịch bản.
 * Dọn dẹp khoảng trắng dư thừa, ký tự chấm câu bị tách rời, và các dòng trống thừa.
 */
export const stripAllDelayTags = (text: string): StripDelayResult => {
  if (!text) return { cleanText: '', removedCount: 0 };

  const regex = new RegExp(DELAY_TAG_REGEX.source, 'gi');
  const matches = text.match(regex);
  const removedCount = matches ? matches.length : 0;

  // 1. Xóa sạch mọi thẻ delay
  let clean = text.replace(regex, '');

  // 2. Xử lý khoảng cách trước dấu câu nếu thẻ nằm ngay trước dấu: ví dụ "từ [delay=1s]." -> "từ."
  clean = clean.replace(/[ \t]+([.,;:!?])/g, '$1');

  // 3. Chuẩn hóa khoảng trắng trên từng dòng (chuyển khoảng cách kép thành đơn, xóa khoảng trắng thừa cuối dòng)
  clean = clean
    .split('\n')
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+$/, ''))
    .join('\n');

  // 4. Rút gọn các dòng trống liên tiếp (tối đa 2 dấu xuống dòng liên tiếp)
  clean = clean.replace(/\n{3,}/g, '\n\n');

  return { cleanText: clean.trim(), removedCount };
};

/**
 * Đếm số lượng thẻ delay tồn tại trong kịch bản
 */
export const countDelayTagsInText = (text: string): number => {
  if (!text) return 0;
  const regex = new RegExp(DELAY_TAG_REGEX.source, 'gi');
  const matches = text.match(regex);
  return matches ? matches.length : 0;
};

export interface TextSegment {
  text: string;
  isDelayTag: boolean;
}

// Tách văn bản thành các phân đoạn thường và phân đoạn thẻ delay được bảo vệ
export const splitByDelayTags = (text: string): TextSegment[] => {
  if (!text) return [];
  const regex = new RegExp(DELAY_TAG_REGEX.source, 'gi');
  const segments: TextSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        text: text.slice(lastIndex, match.index),
        isDelayTag: false,
      });
    }
    segments.push({
      text: match[0],
      isDelayTag: true,
    });
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    segments.push({
      text: text.slice(lastIndex),
      isDelayTag: false,
    });
  }

  return segments;
};

// Lấy danh sách khoảng vị trí [start, end] của toàn bộ thẻ delay
export const getDelayTagRanges = (text: string): { start: number; end: number }[] => {
  if (!text) return [];
  const regex = new RegExp(DELAY_TAG_REGEX.source, 'gi');
  const ranges: { start: number; end: number }[] = [];
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    ranges.push({
      start: match.index,
      end: match.index + match[0].length,
    });
  }

  return ranges;
};

// Kiểm tra xem một vị trí trong chuỗi có nằm lọt vào bên trong thẻ delay hay không
export const isIndexInsideDelayTag = (
  start: number,
  end: number,
  ranges: { start: number; end: number }[]
): boolean => {
  return ranges.some(
    (range) =>
      (start >= range.start && start < range.end) ||
      (end > range.start && end <= range.end) ||
      (start <= range.start && end >= range.end)
  );
};

// 1. Escape các ký tự đặc biệt của Regex (dấu chấm, ngoặc, $, ^, ...)
export const escapeRegExp = (str: string): string => {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};

// 2. Đếm số lượng từ/cụm từ xuất hiện trong văn bản (LOẠI TRỪ hoàn toàn các ký tự trong thẻ delay)
export const countMatchesInText = (
  text: string,
  term: string,
  caseSensitive: boolean = false,
  wholeWord: boolean = false
): number => {
  if (!text || !term || !term.trim()) return 0;
  try {
    let pattern = escapeRegExp(term);
    if (wholeWord) {
      const startsWithWord = /^\w/.test(term);
      const endsWithWord = /\w$/.test(term);
      pattern = `${startsWithWord ? '\\b' : ''}${pattern}${endsWithWord ? '\\b' : ''}`;
    }
    const regex = new RegExp(pattern, caseSensitive ? 'g' : 'gi');

    // Chỉ đếm các vị trí khớp nằm NGOÀI thẻ delay
    const segments = splitByDelayTags(text);
    let total = 0;

    for (const seg of segments) {
      if (seg.isDelayTag) continue; // Bỏ qua thẻ delay
      const matches = seg.text.match(regex);
      if (matches) {
        total += matches.length;
      }
    }

    return total;
  } catch {
    return 0;
  }
};

// 3. Cấu trúc và hàm thực hiện thay thế theo danh sách quy tắc hoặc 1 từ cụ thể
// BẢO VỆ 100% thẻ delay: không thay thế bất kỳ ký tự nào nằm bên trong thẻ delay
export interface ReplaceRule {
  id: string;
  find: string;
  replace: string;
  enabled: boolean;
  caseSensitive?: boolean;
  wholeWord?: boolean;
}

export const applyRulesToText = (
  text: string,
  rules: ReplaceRule[]
): { text: string; count: number } => {
  if (!text) return { text: '', count: 0 };

  // Tách văn bản thành các đoạn thường và đoạn thẻ delay
  let segments = splitByDelayTags(text);
  let totalCount = 0;

  rules.forEach((rule) => {
    if (rule.enabled && rule.find && rule.find.length > 0) {
      try {
        let pattern = escapeRegExp(rule.find);
        if (rule.wholeWord) {
          const startsWithWord = /^\w/.test(rule.find);
          const endsWithWord = /\w$/.test(rule.find);
          pattern = `${startsWithWord ? '\\b' : ''}${pattern}${endsWithWord ? '\\b' : ''}`;
        }
        const flags = rule.caseSensitive ? 'g' : 'gi';
        const regex = new RegExp(pattern, flags);

        // Chỉ thay thế trên các phân đoạn không phải thẻ delay
        segments = segments.map((seg) => {
          if (seg.isDelayTag) {
            // Giữ nguyên vẹn tuyệt đối thẻ delay
            return seg;
          }

          const matches = seg.text.match(regex);
          const matchesCount = matches ? matches.length : 0;

          if (matchesCount > 0) {
            totalCount += matchesCount;
            // Dùng callback function () => rule.replace để tránh ký tự đặc biệt như $1, $& bị hiểu nhầm
            const replaced = seg.text.replace(regex, () => rule.replace);
            return {
              text: replaced,
              isDelayTag: false,
            };
          }
          return seg;
        });
      } catch {
        // Dự phòng (fallback) nếu Regex gặp vấn đề
        segments = segments.map((seg) => {
          if (seg.isDelayTag) return seg;
          const parts = seg.text.split(rule.find);
          const matchesCount = parts.length - 1;
          if (matchesCount > 0) {
            totalCount += matchesCount;
            return {
              text: parts.join(rule.replace),
              isDelayTag: false,
            };
          }
          return seg;
        });
      }
    }
  });

  const processed = segments.map((seg) => seg.text).join('');
  return { text: processed, count: totalCount };
};

