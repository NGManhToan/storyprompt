import { eqName, inferPresence, mentionsName, normalizeVisibleCast } from "./cast.js";
import type { Rejection, SceneDraft, SceneTask } from "./types.js";
import { stripHandSkin } from "./flow.js";
import { countWords, PROMPT_MAX_WORDS, PROMPT_MIN_WORDS, PROMPT_TARGET_WORDS } from "./types.js";

const STOP = new Set([
  "a", "an", "the", "and", "or", "but", "with", "into", "onto", "from", "over", "under",
  "across", "through", "while", "as", "at", "of", "to", "for", "in", "on", "by", "one",
  "her", "his", "their", "they", "them", "she", "he", "its", "it", "this", "that", "then",
  "than", "once", "down", "just", "only", "when", "before", "after", "toward", "towards",
  "medium", "shot", "eye", "level", "warm", "practical", "lamp", "against", "cool", "night",
  "shallow", "focus", "still", "frame", "cinematic", "wide", "close", "camera", "depth",
  "field", "soft", "fill", "key", "rim", "natural", "light", "lighting", "color", "grade",
  "photo", "photoreal", "reference", "image", "images", "rendered", "text", "appearance",
  "quiet", "clear", "steady", "measured", "grounded", "visible", "immediate", "concrete",
  // Từ máy quay / bố cục: trùng giữa hai cảnh cùng địa điểm không phải là mượn hành động.
  "static", "view", "captures", "capturing", "shows", "showing", "where", "frame", "framed", "scene",
  "angle", "composition", "atmosphere", "mood", "present", "people", "empty", "there",
]);

const VI_MARK = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
const VI_WORDS =
  /\b(?:khong|không|nhung|những|trong|dang|đang|mot|một|cua|của|voi|với|nhin|nhìn|dung|đứng)\b/i;
const UNNAMED =
  /\b(?:a|an|the)\s+(?:man|woman|boy|girl|person|stranger|figure|guy|lady)\b|\b(?:someone|somebody|people|crowd)\b/i;
const OVERLAY =
  /\b(?:subtitle|subtitles|caption|captions|watermark|title card|on-screen text|onscreen text|text overlay|chyron|lower third)\b/i;
const READABLE =
  /\b(?:sign|letter|note|screen|page|banner)\b[^.]{0,48}\b(?:reads|says|reading)\b|\b(?:showing|displaying|reading|with|bearing)\s+the\s+(?:text|words?)\b|\bin\s+(?:\w+\s+){0,2}letters\b/i;
const DANGLING =
  /\b(?:and|or|but|with|to|of|for|the|a|an|in|on|at|from|into|onto)\s*[.!?]?$/i;

/**
 * Cảm xúc là nhãn, không phải hình ảnh (kịch bản gốc cũng cấm "panic", "dread", "frantic"…).
 * Ảnh 2D phẳng chỉ cần hành động và tư thế.
 */
export const EMOTION_WORDS =
  /\b(?:dread(?:ful|ing)?|panic(?:ked|king|ky)?|worr(?:y|ied|ies|ying)|fear(?:s|ful|fully)?|afraid|scared|frighten(?:ed|ing)?|anxi(?:ous|ety)|nervous(?:ly)?|terrif(?:ied|ying)|terror|horror|horrified|hysteri(?:a|cal)|despair(?:ing)?|desperat(?:e|ely|ion)|agon(?:y|ized|izing)|anguish(?:ed)?|frantic(?:ally)?|distress(?:ed)?|stress(?:ed|ful)?|sorrow(?:ful)?|grief|sad(?:ness|ly)?|angry|anger|furious|shock(?:ed|ing)?|overwhelm(?:ed|ing)|helpless(?:ness)?|dismay(?:ed)?|unease|uneasy|apprehensi(?:on|ve))\b/i;

/** Ánh sáng kịch tính kiểu điện ảnh: lệch phong cách 2D phẳng, ít đổ bóng. */
export const DRAMA_LIGHT =
  /\b(?:(?:long|deep|dark|heavy|stark|harsh|sharp|hard)\s+(?:\w+\s+)?shadows?|casting\s+(?:\w+\s+){0,2}shadows?|cast\s+(?:\w+\s+){0,2}shadows?|harsh|flicker(?:ing|s|ed)?|moody|dramatic(?:ally)?|ominous|eerie|gloomy|sinister|foreboding|haunting|menacing|noir|chiaroscuro|cinematic|volumetric|glaring|blinding|stark(?:ly)?|brooding|bleak|oppressive)\b/i;

/** Thay You bằng "a hand"/"a person" là sai quy tắc @You của AI Studio. */
const HAND_STAND_IN = /\b(?:a|an|some)\s+(?:hand|hands|pair of hands)\b|\b(?:follows|shows|captures|watches)\s+hands?\b/i;

/** "@You looking at Garrett": file mẫu luôn cho người được kể đứng một mình trong khung. */
const OBSERVER =
  /@You\b[^,.]{0,40}?\b(?:looking(?: over| up| across)? at|watching|observing|glancing(?: over)? at|listening to|staring at|facing|turning toward)\s+@?([A-Z][a-z]+)\b/;

/** "@Garrett" khi Garrett không có trong roster → "Garrett" (quy ước file mẫu: người ngoài roster không gắn @). */
export function untagForeign(prompt: string, knownNames: string[]): string {
  return prompt.replace(/@([A-Z][\p{L}'-]*)/gu, (whole, name: string) => {
    const base = name.replace(/'s$/, "");
    return knownNames.some((item) => eqName(item, base)) ? whole : name;
  });
}

export function observerName(prompt: string): string | null {
  const match = OBSERVER.exec(prompt);
  return match && match[1] !== "You" ? match[1] : null;
}

export type Verdict = { ok: boolean; rejections: Rejection[] };

/** "no people present", "nobody", "without anyone"… là phủ định, không phải thêm người lạ vào khung. */
const NEGATED_PEOPLE =
  /\b(?:no|without(?:\s+any)?|empty of|free of|devoid of|absent of|not a single)\s+(?:other\s+)?(?:people|person|persons|figures?|crowds?|one|man|woman|stranger)\b|\bnobody\b|\bno-one\b/gi;

export function hasUnnamedCharacter(prompt: string): boolean {
  return UNNAMED.test(prompt.replace(NEGATED_PEOPLE, " "));
}

/**
 * Chuẩn hoá kết cụm theo file prompt mẫu: cụm cảnh không có dấu chấm cuối (code nối ", <khối phong cách>").
 * Model lỡ thêm một dấu chấm thì bỏ đi (fixed = true). Câu thật sự cụt (dấu phẩy, ba chấm, từ nối) giữ nguyên để validator loại.
 */
export function repairEnding(prompt: string): { prompt: string; fixed: boolean } {
  const text = (prompt ?? "").replace(/\s+$/u, "");
  if (!text) return { prompt: text, fixed: false };
  if (/(?:…|\.\.\.)$/.test(text)) return { prompt: text, fixed: false };
  if (/[\p{L}\p{N}%)]\.$/u.test(text)) return { prompt: text.slice(0, -1), fixed: true };
  return { prompt: text, fixed: false };
}

function looseNorm(value: string): string {
  return value
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Tỷ lệ 3-gram từ của anchor có trong văn bản (0..1). */
export function anchorCoverage(anchor: string, text: string): number {
  const words = looseNorm(anchor).split(" ").filter(Boolean);
  if (words.length < 3) return looseNorm(text).includes(looseNorm(anchor)) && words.length ? 1 : 0;
  const haystack = ` ${looseNorm(text)} `;
  let hit = 0;
  let total = 0;
  for (let index = 0; index <= words.length - 3; index += 1) {
    total += 1;
    if (haystack.includes(` ${words.slice(index, index + 3).join(" ")} `)) hit += 1;
  }
  return total ? hit / total : 0;
}

export function contentWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9'\s-]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 3 && !STOP.has(word));
}

export function fourGrams(words: string[]): Set<string> {
  const grams = new Set<string>();
  for (let index = 0; index <= words.length - 4; index += 1) {
    grams.add(words.slice(index, index + 4).join(" "));
  }
  return grams;
}

export function visualKey(environment: string, prompt: string): string {
  return contentWords(`${environment} ${prompt}`).join(" ");
}

function norm(value: string): string {
  return value.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
}

export function canonSceneId(raw: string, known: string[]): string | null {
  const text = String(raw ?? "").trim();
  if (known.includes(text)) return text;
  if (/^\d+$/.test(text)) {
    const padded = text.padStart(3, "0");
    if (known.includes(padded)) return padded;
  }
  return null;
}

export function validateDraft(
  draft: SceneDraft,
  task: SceneTask,
  knownNames: string[],
  neighborPrompts: { sceneId: string; prompt: string }[],
  seenKeys: Map<string, string>,
): Verdict {
  const rejections: Rejection[] = [];
  const prompt = draft.prompt?.trim() ?? "";
  const presence = inferPresence(task.source, knownNames);
  const cast = normalizeVisibleCast(draft.visible_cast, knownNames);

  if (VI_MARK.test(prompt) || VI_WORDS.test(prompt)) {
    rejections.push({ code: "wrongLanguage", detail: "Prompt phải là tiếng Anh." });
  }

  const words = countWords(stripHandSkin(prompt));
  if (words < PROMPT_MIN_WORDS || words > PROMPT_MAX_WORDS) {
    rejections.push({ code: "wordCount", detail: `Prompt có ${words} từ. Cần ${PROMPT_MIN_WORDS}–${PROMPT_MAX_WORDS} từ.` });
  }

  // Prompt là một cụm ngắn, không bắt buộc dấu chấm cuối (code nối khối phong cách bằng dấu phẩy).
  if (
    /(?:…|\.\.\.)\s*$/.test(prompt) ||
    /[,:;]\s*$/.test(prompt) ||
    DANGLING.test(prompt)
  ) {
    rejections.push({ code: "incompleteEnding", detail: "Câu bị cụt hoặc kết thúc bằng từ nối." });
  }

  if (OVERLAY.test(prompt) || READABLE.test(prompt) || /[“"][^”"]{2,}[”"]/.test(prompt)) {
    rejections.push({ code: "overlayText", detail: "Prompt đang yêu cầu chữ trên hình." });
  }

  // @Tên chỉ hợp lệ với tên trong roster (Flow chọn ảnh tham chiếu theo @tên asset); mã màu vẫn cấm.
  const promptNoSkin = stripHandSkin(prompt);
  const strayTags = [...prompt.matchAll(/@([\p{L}][\p{L}\p{N}_]*)/gu)]
    .map((match) => match[1])
    .filter((tag) => !knownNames.some((name) => eqName(name, tag)));
  if (strayTags.length || /#[0-9a-f]{3,8}\b/i.test(promptNoSkin)) {
    rejections.push({
      code: "appearanceOverride",
      detail: strayTags.length
        ? `@${strayTags[0]} không có trong danh sách nhân vật. Chỉ gắn @ cho tên trong roster.`
        : "Không dùng mã màu. Ngoại hình để ảnh tham chiếu của Flow.",
    });
  }

  const emotion = EMOTION_WORDS.exec(promptNoSkin)?.[0];
  const drama = DRAMA_LIGHT.exec(promptNoSkin)?.[0];
  if (emotion || drama) {
    rejections.push({
      code: "styleClash",
      detail: emotion
        ? `Từ cảm xúc "${emotion}" bị cấm: ảnh 2D phẳng chỉ tả hành động và tư thế, không tả cảm xúc.`
        : `Ánh sáng/bóng kịch tính "${drama}" lệch phong cách 2D phẳng: dùng ánh sáng đều, dịu (soft daylight, plain lamp light).`,
    });
  }

  const standIn = HAND_STAND_IN.test(promptNoSkin) && knownNames.some((name) => eqName(name, "You"));
  if (hasUnnamedCharacter(prompt) || standIn) {
    rejections.push({
      code: "unnamedCharacter",
      detail: standIn
        ? "Không thay @You bằng \"a hand\"/\"a person\": viết rõ @You's hand hoặc @You."
        : presence.present.length
          ? "Hãy gọi đúng tên nhân vật đang trong khung, đừng dùng man/woman/person."
          : "Cảnh không có người trong khung nhưng prompt thêm người không tên.",
    });
  }

  for (const name of cast) {
    // Người kể "You" được lên hình ở bất kỳ cảnh nào (file mẫu: bạn quỳ cạnh máy giặt ở cảnh kết).
    // Người ngoài roster (vd. Garrett) viết tên thường và được lên hình khi câu kể về họ, kể cả khi câu chỉ nói "he".
    const onRoster = knownNames.some((item) => eqName(item, name));
    if (onRoster && !eqName(name, "You") && !presence.present.some((item) => eqName(item, name))) {
      rejections.push({
        code: "castAbsent",
        detail: `${name} không đứng trong cảnh này (chỉ được nhắc hoặc đã rời khung).`,
      });
    }
    if (!mentionsName(prompt, name)) {
      rejections.push({
        code: "castInconsistent",
        detail: `${name} có trong visible_cast nhưng không xuất hiện trong prompt.`,
      });
    }
  }

  for (const name of knownNames) {
    if (mentionsName(prompt, name) && !cast.some((item) => eqName(item, name))) {
      rejections.push({
        code: "castInconsistent",
        detail: presence.mentionedOnly.some((item) => eqName(item, name))
          ? `OFFFRAME ${name}: chỉ được nhắc hoặc nghe qua điện thoại/tin nhắn, không vào khung.`
          : `Prompt nhắc ${name} nhưng visible_cast không có tên đó.`,
      });
    }
  }

  const watched = observerName(prompt);
  if (watched) {
    rejections.push({ code: "observerShot", detail: `${watched}` });
  }

  // Cảnh có "you" vẫn có thể là B-Roll đồ vật (file mẫu: ~60% cảnh là B-Roll); chỉ bắt khi có nhân vật roster khác.
  if (!cast.length && presence.present.some((name) => !eqName(name, "You"))) {
    rejections.push({
      code: "castMissing",
      detail: `Cảnh có ${presence.present.join(", ")} nhưng visible_cast đang trống.`,
    });
  }

  const borrow: string[] = [];
  const anchor = norm(draft.source_anchor ?? "");
  const source = norm(task.source);
  // Cho phép model đổi dấu câu / ngoặc kép khi chép anchor; chỉ loại khi phần lớn anchor không thuộc cảnh này
  // hoặc khớp cảnh bên cạnh tốt hơn.
  const own = anchor.length >= 8 ? (source.includes(anchor) ? 1 : anchorCoverage(anchor, source)) : 0;
  const best = Math.max(0, ...task.neighbors.map((neighbor) => anchorCoverage(anchor, neighbor.source)));
  if (anchor.length < 8 || own < 0.8 || best > own) {
    const fromNeighbor = anchor.length >= 8 && best > own && best >= 0.8;
    borrow.push(
      fromNeighbor
        ? "source_anchor chép từ cảnh bên cạnh."
        : "source_anchor không nằm trong lời của đúng cảnh này.",
    );
  }

  // Bỏ từ mô tả địa điểm của chính cảnh (environment) trước khi so 4-gram: cùng địa điểm thì được, cùng hành động thì không.
  const place = new Set(contentWords(draft.environment ?? ""));
  const actionWords = (text: string) => contentWords(text).filter((word) => !place.has(word));
  const grams = fourGrams(actionWords(prompt));
  // Câu bị cắt đôi giữa hai cue: cụm chữ có trong lời của chính cảnh này thì cảnh này buộc phải nhắc lại,
  // đó không phải mượn hành động của cảnh bên cạnh (chỉ cụm KHÔNG nằm trong lời cảnh này mới bị tính).
  const ownGrams = fourGrams(contentWords(task.source));
  for (const neighbor of neighborPrompts) {
    if (neighbor.sceneId === task.sceneId) continue;
    const shared = [...fourGrams(actionWords(neighbor.prompt))].find((gram) => grams.has(gram) && !ownGrams.has(gram));
    if (shared) {
      borrow.push(`Cụm hành động trùng cảnh ${neighbor.sceneId}: “${shared}”.`);
      break;
    }
  }
  if (borrow.length) {
    rejections.push({ code: "borrowedAction", detail: borrow.join(" ") });
  }

  const key = visualKey(draft.environment ?? "", prompt);
  const owner = key ? seenKeys.get(key) : undefined;
  if (key && owner && owner !== task.sceneId) {
    rejections.push({
      code: "duplicateVisualKey",
      detail: `Trùng hình với cảnh ${owner}.`,
    });
  }

  return { ok: rejections.length === 0, rejections };
}

/** Phản hồi viết lại bằng tiếng Anh, có mục tiêu cụ thể (model viết prompt tiếng Anh). */
export function retryFeedback(rejections: Rejection[]): string {
  const lines = new Set<string>();
  for (const item of rejections) {
    const before = lines.size;
    switch (item.code) {
      case "wordCount": {
        const words = Number(/(\d+)/.exec(item.detail)?.[1] ?? 0);
        lines.add(
          words && words < PROMPT_MIN_WORDS
            ? `The prompt had ${words} words; it must be ${PROMPT_TARGET_WORDS} words (hard limit ${PROMPT_MIN_WORDS}-${PROMPT_MAX_WORDS}). Add the concrete object, figure or action from THIS scene's source.`
            : `The prompt had ${words || "too many"} words; it must be ${PROMPT_TARGET_WORDS} words (hard limit ${PROMPT_MIN_WORDS}-${PROMPT_MAX_WORDS}). Cut light, setting filler and adjectives; keep shot opener, subject and object.`,
        );
        break;
      }
      case "wrongLanguage":
        lines.add("Write the prompt in English only.");
        break;
      case "incompleteEnding":
      case "truncated":
        lines.add("End the prompt with a complete sentence and a period.");
        break;
      case "observerShot":
        lines.add(`Show ${item.detail} alone, e.g. "Medium shot of ${item.detail} ...": do not frame the narrator watching or looking at ${item.detail}. Remove You from visible_cast.`);
        break;
      case "unnamedCharacter":
        lines.add("Do not add unnamed people (man, woman, someone, crowd). Use roster names only, or show no person.");
        break;
      case "castAbsent":
      case "castInconsistent":
      case "castMissing":
        lines.add(
          item.code === "castAbsent" || item.detail.startsWith("OFFFRAME")
            ? `Cast: ${item.detail} Remove that name from the prompt and from visible_cast. Someone heard only by phone, call or message is NOT in frame: show the phone, the screen or @You instead.`
            : `Cast: ${item.detail} visible_cast must list exactly the named people shown in the prompt.`,
        );
        break;
      case "styleClash":
        lines.add(`${item.detail} Rewrite with neutral physical action only. Light: soft daylight or plain lamp light, no dramatic shadows. No emotion words.`);
        break;
      case "borrowedAction":
        lines.add("Depict only this scene's own action; do not reuse the neighbor scene's action or wording. source_anchor must be copied verbatim from this scene's SOURCE.");
        break;
      case "duplicateVisualKey":
        lines.add("This image duplicates an earlier scene. Change the camera angle, framing and focal action.");
        break;
      case "overlayText":
        lines.add("No readable text, captions or quoted words in the image.");
        break;
      case "appearanceOverride":
        lines.add("Tag only roster names with @. No hex colors or appearance descriptions.");
        break;
      default:
        lines.add(`${item.detail}`);
    }
    if (lines.size > before) {
      const last = [...lines].pop()!;
      lines.delete(last);
      lines.add(`[${item.code}] ${last}`);
    }
  }
  return [...lines].join(" ");
}
