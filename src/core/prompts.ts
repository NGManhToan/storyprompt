import { inferPresence } from "./cast.js";
import { expectedOutput, outputBudget } from "./laneLimits.js";
import type { GenerateRequest, SceneDraft, SceneTask, StoryBible } from "./types.js";
import { PROMPT_MAX_WORDS, PROMPT_MIN_WORDS, PROMPT_TARGET_WORDS } from "./types.js";

export const SCENE_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  properties: {
    scenes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          scene_id: { type: "string" },
          title: { type: "string" },
          environment: { type: "string" },
          prompt: { type: "string" },
          visible_cast: { type: "array", items: { type: "string" } },
          source_anchor: { type: "string" },
          camera_angle: { type: "string" },
          shot_sequence: { type: "string" },
          visual_action: { type: "string" },
        },
        required: [
          "scene_id",
          "title",
          "environment",
          "prompt",
          "visible_cast",
          "source_anchor",
          "camera_angle",
          "shot_sequence",
          "visual_action",
        ],
      },
    },
  },
  required: ["scenes"],
};

/**
 * Schema riêng cho từng lô: đúng N hàng (minItems = maxItems = N) và scene_id chỉ được là các id của lô.
 * Gemini structured output hỗ trợ minItems/maxItems/enum (không hỗ trợ uniqueItems), nên trùng id vẫn phải lọc ở pipeline.
 */
/**
 * Gemini từ chối schema có quá nhiều trạng thái ("too many states for serving") khi lô lớn có cả enum id
 * lẫn minItems/maxItems (đo 27/11: lô 44 cảnh bị 400, lô 20 cảnh qua). Trên ngưỡng này bỏ các ràng buộc đó;
 * validator vẫn bắt id lạ, trùng và thiếu nên chất lượng prompt không đổi.
 */
export const STRICT_SCHEMA_MAX_IDS = 24;

/** Bỏ enum/minItems/maxItems khỏi schema cảnh (dùng khi lô lớn hoặc khi nhà cung cấp kêu schema quá phức tạp). */
export function relaxSceneSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const base = schema as { properties?: { scenes?: { items?: { properties?: Record<string, unknown> } & Record<string, unknown> } & Record<string, unknown> } } & Record<string, unknown>;
  const scenes = base.properties?.scenes;
  if (!scenes?.items?.properties) return schema;
  const { minItems: _min, maxItems: _max, ...rest } = scenes as Record<string, unknown>;
  return {
    ...base,
    properties: {
      ...base.properties,
      scenes: {
        ...rest,
        items: { ...scenes.items, properties: { ...scenes.items.properties, scene_id: { type: "string" } } },
      },
    },
  };
}

export function sceneSchemaFor(sceneIds: string[]): Record<string, unknown> {
  const base = SCENE_RESPONSE_SCHEMA as {
    properties: { scenes: { items: { properties: Record<string, unknown> } & Record<string, unknown> } & Record<string, unknown> };
  } & Record<string, unknown>;
  const items = base.properties.scenes.items;
  const ids = [...new Set(sceneIds)];
  if (ids.length > STRICT_SCHEMA_MAX_IDS) return relaxSceneSchema(base);
  return {
    ...base,
    properties: {
      scenes: {
        ...base.properties.scenes,
        ...(ids.length ? { minItems: ids.length, maxItems: ids.length } : {}),
        items: {
          ...items,
          properties: {
            ...items.properties,
            scene_id: ids.length ? { type: "string", enum: ids } : { type: "string" },
          },
        },
      },
    },
  };
}

export const BIBLE_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  properties: {
    characters: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          name: { type: "string" },
          note: { type: "string" },
        },
        required: ["name", "note"],
      },
    },
    locations: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          name: { type: "string" },
          lighting: { type: "string" },
        },
        required: ["name", "lighting"],
      },
    },
  },
  required: ["characters", "locations"],
};

export const AESTHETIC_FOOTER =
  "modern 2D webtoon comic style, crisp ink line art, cel-shaded, warm daylight, clean frame, no text, 16:9";

export const SYSTEM_SCENES = `You are a storyboard artist writing short still-image prompts for Google Flow, for a long-form 2D webtoon video essay narrated over the images.
Return JSON only, matching the schema. No markdown.
Write one object for every requested scene_id. Do not skip an id. Do not invent ids.

PROMPT FORM (most important):
prompt: ONE short English phrase of 14 to 24 words (hard limit 12-28). No ending period. No art-style or mood words: code appends the style. Only wide shots may end with a short plain daylight phrase ("in soft morning light").
Start with exactly one shot opener, then the subject and the concrete visual of THIS scene's line:
- "Close-up B-Roll shot of ..." the object, document, phone screen, app alert, statement, receipt, chart, calendar or calculator that the line is about.
- "Medium shot of <Name> ..." a person doing a physical action or holding/looking at something.
- "Wide interior shot of ...", "Wide exterior shot of ..." or "Wide shot of ..." to establish a place when the story arrives somewhere.
- "Over-the-shoulder shot from behind <Name> ..." looking at a document, screen or another person.
- "First-person POV of <Name>'s hand ..." rare: only when the line is about the narrator's hand handling an object (a wrench, a pen, a card).
- "Overhead flat-lay B-Roll shot of ..." several objects spread on a table; "Wide map cutaway of ..." for geography.
Put "Flashback " in front of the opener (for example "Flashback medium shot of ...", "Flashback wide exterior shot of ...", "Flashback close-up B-Roll shot of ...") whenever the line tells an earlier part of someone's history: years ago, at age N, back then, used to, when he started, his first job, a past purchase or past decision. Backstory sections ("you remembered", "years prior", "years ago", "at 26", "for four years", "he had purchased") get the prefix on the scenes that picture that past: the people, places and documents of that earlier time. Present-day explanation and the present-day setting are not flashbacks. Use the prefix mostly on medium and wide shots of people and places in that past; a close-up B-Roll of a document or figure normally stays a plain "Close-up B-Roll shot of" even inside a backstory (about one flashback in five is a close-up). In a story with backstory roughly one scene in eight is a flashback.

SHOT MIX per 100 scenes: about 56 close-up B-Roll, 16 medium shots, 9 wide interior/exterior/establishing shots, 4 over-the-shoulder, 2 first-person POV hand shots, plus the occasional overhead flat-lay or map. The narrator appears in about 20 of 100 scenes. Wide shots also work as a breather on short abstract lines ("the trigger and the immediate contract reality", "11 years ago"): show the place the story is in, such as the store, the home, the apartment, the street or the kitchen. Give each new place one wide establishing shot when the story first reaches it.

WHAT TO SHOW:
Most narration in a video essay is explanation, numbers and consequences: show it as a close-up B-Roll of the concrete object the line talks about, and put the exact figures from the source into the object (for example "a statement highlighting a 28.49% variable rate on $39,400", "a pay stub showing a $46,000 salary", "a chart showing a 3.4% shortfall"). Whenever the line contains a dollar amount, percentage, age, count or date, copy it exactly into the prompt. Roughly half or more of all scenes are B-Roll.
A B-Roll shot shows only the object: never put the narrator, "your", "for you" or any at-sign tag into a B-Roll prompt, and leave visible_cast empty.
Show a person only when this scene's own line has that person doing or experiencing something visible (standing at a counter, placing a receipt, staring at a phone, walking past tables, kneeling beside a machine). General narration, advice, reasoning, rules of thumb, memories, explanations and questions to the viewer are B-Roll of the object, chart or document, not the narrator's face.
When the line is about another named person, show THAT person alone (Medium shot of Name ...). Never add the narrator as an observer: no "watching", "observing", "looking over at", "listening to" Name.
Where the story moves to a new place, or describes a street, store, office or home, open with a wide interior or exterior shot of it.
A simple visible expression or posture is fine ("with a relaxed grin", "with stiff posture", "with a tense expression"). Never write emotion labels (dread, panic, worried, fear, afraid, anxious, nervous, stressed, sad, angry, desperate, frantic, terrified, horror, despair, grief).

PEOPLE AND NAMES:
ROSTER names have reference images. Tag a roster character on camera with an at-sign exactly as spelled, e.g. "@Name", and use third-person verbs. Never put an at-sign on anything else.
People named in the source who are NOT on the roster (for example a neighbor or coworker called Garrett) are written by their plain name with no at-sign, and may appear on camera when the line is about them. Never replace a named person with "a man", "a woman", "a person" or "someone".
Never describe skin, face, hair, body or clothes of people. Do not write hex color codes. Age is allowed only as a story fact ("at age twenty-seven").
Anyone who is only heard, called, texted or emailed is NOT in frame: show the phone or screen instead.
Channel outro lines (like, subscribe, comment below, see you in the next essay) are not visuals: show the story's last visual moment or a calm wide shot of the current place.

CUTAWAY:
When this scene's line is about a named person doing something, show that person, not the narrator. Off-screen and voice-over speakers stay out of frame.

CROSS-REFERENCE:
The STORY CONTEXT WINDOW or MASTER_SCRIPT is the spatial anchor: keep the current place until the story moves.
Neighbor blocks are read-only. Never borrow their actions, props, or figures.

VARIETY:
Never use the same subject twice in a row. Alternate B-Roll close-ups with medium, over-the-shoulder and wide shots so a run of scenes does not repeat the same framing.

FORBIDDEN:
No dialogue, quotations, subtitles, captions, readable signs, title cards or quoted words. Describe what a screen or document shows ("displaying a credit limit alert"), never "reads"/"says".
No dramatic lighting words (shadows, harsh, moody, cinematic, noir, neon glow).

visible_cast: only roster bodies inside the frame (never non-roster names).
environment: short English location.
title: short English scene title.
camera_angle: the opener you used, such as close-up B-Roll, medium shot, wide shot, over-the-shoulder, first-person POV.
shot_sequence: which angle this is inside the current location, such as Shot 2/4.
visual_action: one short English clause of the action.
source_anchor: an exact short quote from THIS scene's source. Never quote a read-only neighbor.
If a previous draft was rejected, repair only the named faults.`;

export function systemForScenes(bible: boolean): string {
  if (!bible) {
    return SYSTEM_SCENES;
  }
  return `${SYSTEM_SCENES}\nA story bible is included. Keep the place names consistent with it, but do not add lighting words to the prompt. Do not add actions from other scenes.`;
}

export const SYSTEM_BIBLE = `You extract a story bible for image-prompt consistency.
Return JSON only.
characters: names only, plus a short note about when they are on camera. Never describe appearance, wardrobe, age, or body.
locations: distinct places and the lighting that should stay stable there.
Do not write image prompts.`;

export function estimateTokens(systemText: string, promptText: string, maxOutputTokens: number): number {
  return Math.ceil((systemText.length + promptText.length) / 4) + Math.ceil(maxOutputTokens * 0.25);
}

export function estimateInputTokens(systemText: string, promptText: string): number {
  return Math.ceil((systemText.length + promptText.length) / 3.6);
}

function bibleBlock(bible?: StoryBible | null): string {
  if (!bible) return "";
  const people = bible.characters
    .map((character) => `- ${character.name}: ${character.note}`)
    .join("\n");
  const places = bible.locations
    .map((location) => `- ${location.name}: ${location.lighting}`)
    .join("\n");
  return [
    "STORY BIBLE (consistency of place and light only. Do not import actions from other scenes. Do not describe appearance.)",
    "Characters:",
    people || "- (none)",
    "Locations:",
    places || "- (none)",
  ].join("\n");
}

const NEIGHBOR_CHARS = 220;

function brief(text: string, limit: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length <= limit ? clean : `${clean.slice(0, limit).replace(/\s+\S*$/, "")} …`;
}

function renderTask(task: SceneTask, knownNames: string[] = []): string {
  const offFrame = knownNames.length ? inferPresence(task.source, knownNames).mentionedOnly : [];
  // Cảnh bên cạnh chỉ gửi tóm tắt ngắn: đủ để giữ không gian, không đủ chi tiết để model chép hành động.
  const neighbors = task.neighbors
    .map(
      (neighbor) =>
        `### SCENE ${neighbor.sceneId}\nSTATUS: READ-ONLY NEIGHBOR. Do not depict this action, prop, or blocking.\nTITLE: ${neighbor.title}\nGIST: ${brief(neighbor.source, NEIGHBOR_CHARS)}`,
    )
    .join("\n\n");
  return [
    `### SCENE ${task.sceneId}`,
    "STATUS: WRITE THIS SCENE ONLY",
    `TITLE: ${task.title}`,
    `LIKELY ON CAMERA (hint, confirm against the source): ${likelyHint(task.likelyPresent)}`,
    offFrame.length ? `OFF-FRAME (only heard, called, messaged or mentioned; do NOT name or show): ${offFrame.join(", ")}` : "",
    "SOURCE (only this text belongs to this scene; source_anchor must be copied verbatim from it):",
    task.source,
    task.plan ?? "",
    task.feedback ? `PREVIOUS DRAFT REJECTED: ${task.feedback}` : "",
    neighbors ? `NEIGHBOR CONTEXT\n${neighbors}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

const MASTER_CAP = 20_000;
/** Cửa sổ ngữ cảnh mặc định mỗi lô (ký tự). Trước đây gửi tới 20.000 ký tự master script mỗi lô. */
export const CONTEXT_WINDOW_CAP = 3_600;

export function clipMasterScript(text: string): { text: string; trimmed: boolean } {
  const clean = text.trim();
  if (clean.length <= MASTER_CAP) return { text: clean, trimmed: false };
  return { text: `${clean.slice(0, MASTER_CAP)}\n[master script trimmed for this request]`, trimmed: true };
}

/**
 * Lấy đoạn master script quanh vị trí của lô thay vì gửi cả kịch bản.
 * Tìm theo đoạn đầu lời thoại của cảnh đầu lô; nếu không thấy thì lấy theo tỷ lệ vị trí.
 */
export function windowMasterScript(
  master: string,
  probe: string,
  position: number,
  cap = CONTEXT_WINDOW_CAP,
): string {
  const clean = master.trim();
  if (clean.length <= cap) return clean;
  const needle = probe.replace(/\s+/g, " ").trim().slice(0, 40);
  const flat = clean.replace(/\s+/g, " ");
  let at = needle.length >= 12 ? flat.indexOf(needle) : -1;
  if (at < 0) at = Math.round(Math.min(1, Math.max(0, position)) * flat.length);
  const start = Math.max(0, Math.min(flat.length - cap, at - Math.round(cap * 0.35)));
  const slice = flat.slice(start, start + cap);
  return `${start > 0 ? "… " : ""}${slice}${start + cap < flat.length ? " …" : ""}`;
}

/** Cửa sổ ngữ cảnh theo cảnh: ±k cảnh quanh lô, mỗi cảnh một dòng tóm tắt. */
export function sceneContextWindow(
  scenes: { sceneId: string; title: string; source: string }[],
  batchIds: string[],
  k: number,
  cap = CONTEXT_WINDOW_CAP,
): string {
  if (!scenes.length || !batchIds.length || k <= 0) return "";
  const first = scenes.findIndex((scene) => scene.sceneId === batchIds[0]);
  const last = scenes.findIndex((scene) => scene.sceneId === batchIds[batchIds.length - 1]);
  if (first < 0 || last < 0) return "";
  const ids = new Set(batchIds);
  const rows = scenes
    .slice(Math.max(0, first - k), Math.min(scenes.length, last + k + 1))
    .filter((scene) => !ids.has(scene.sceneId))
    .map((scene) => `[${scene.sceneId}] ${scene.title}: ${brief(scene.source, 160)}`);
  let text = rows.join("\n");
  if (text.length > cap) text = `${text.slice(0, cap)} …`;
  return text;
}

/**
 * Mẫu prompt theo file "đúng ý" của người dùng (voice essay: ~60% B-Roll đồ vật/màn hình có số liệu, @You khi bạn có hành động,
 * nhân vật ngoài roster gọi tên thường). Chỉ để học hình thức; model không được chép nội dung.
 */
/** "you" có trong gần như mọi câu kể ngôi hai: không gợi ý @You lên hình, chỉ nhắc điều kiện (file mẫu: ~20% cảnh có @You). */
function likelyHint(present: string[]): string {
  const others = present.filter((name) => name.toLowerCase() !== "you");
  const you = others.length !== present.length;
  const list = others.join(", ") || (you ? "(no one required)" : "(no person)");
  return you ? `${list}; the narrator "you" is mentioned: show the narrator only for a visible physical action in this line, otherwise B-Roll` : list;
}

/**
 * Cặp mẫu (câu kể → prompt) lấy nguyên từ file prompt "đúng ý" của bạn (29/11, video Garrett).
 * Gửi trong promptText (không nằm trong SYSTEM_SCENES). Tên Garrett chỉ giữ khi kịch bản đang viết có Garrett,
 * nếu không thì đổi thành tên giữ chỗ và cấm dùng lại.
 */
const REFERENCE_PAIRS: Array<[string, string, boolean]> = [
  ["at 9:40 Saturday morning you stood at the local appliance service desk and placed a 386 dollar receipt", "Medium shot of @You standing calmly at an appliance service counter placing a paper receipt into a folder", true],
  ["for a replacement washer pump into your folder", "First-person POV of @You's hand sliding a receipt for a washer pump into an open folder on the service counter", true],
  ["only to glance over and see Garrett a 38 year old regional sales lead staring at a banking app notification", "Medium shot of Garrett standing near the service area looking down at a banking app notification on his smartphone screen", false],
  ["warning him of an imminent credit limit adjustment that single digital notification signaled the expiration of his promotional 0% window", "Close-up B-Roll shot of a smartphone screen displaying a credit limit adjustment alert and promotional window expiration notice on a counter", false],
  ["immediately activating a 28.49% variable rate on $39,400 of rolled over balance transfers", "Close-up B-Roll shot of a credit card balance transfer statement highlighting a 28.49% variable rate on $39,400 beside a pen", false],
  ["the trigger and the immediate contract reality", "Wide interior shot of a bright appliance store service desk with warranty binders and shelving in warm morning light", false],
  ["while you were still at the counter confirming the warranty terms on the new pump", "Over-the-shoulder shot from behind @You at the service counter reviewing a warranty sheet beside a replacement washer pump box", true],
  ["you noticed Garrett leaning against the adjacent kiosk his posture rigid as he toggled between three different credit card applications on his phone", "Medium shot of Garrett leaning against a store kiosk with stiff posture while switching between credit card apps on his phone", false],
  ["that pushed his balance from $24,000 up to 39,000", "Wide interior shot of a modern living room and kitchen dining space with updated lighting and fixtures", false],
  ["he consistently hit his sales quotas and managed a territory of 12 states", "Wide map cutaway B-Roll shot of a 12-state regional sales territory with route pins on a desk table", false],
  ["you remembered meeting Garrett four years prior when he had first received his promotion to regional sales lead", "Flashback medium shot of Garrett at an office desk celebrating a promotion to regional sales lead with a folder", false],
  ["he had purchased a new luxury vehicle", "Flashback wide exterior shot of a new luxury sedan parked in a paved driveway in morning light", false],
  ["he had routed his commission checks into lifestyle upgrades assuming his quarterly bonuses", "Flashback medium shot of Garrett walking past restaurant tables and shopping bags with a relaxed grin", false],
  ["and triggering a 28.49% variable rate that generated $935 a month in interest alone", "Close-up B-Roll shot of a monthly interest calculation showing $935 in interest charges on a statement", false],
  ["you recalled your own experience 12 years prior at 26 you had taken out a personal loan for $5,000", "Flashback medium shot of @You at age twenty-six holding moving boxes near a personal loan agreement for $5,000", true],
  ["thinking that the low monthly payments meant the debt was manageable", "Flashback close-up B-Roll shot of a monthly loan payment schedule showing low initial installments beside an empty savings line", false],
  ["you kept your lifestyle static routing the surplus into tax advantaged accounts like a 4 0 1 k and a Roth IRA", "Close-up B-Roll shot of retirement and investment account statements for a 401(k) and Roth IRA on a desk", false],
  ["11 years ago your financial baseline looked nothing", "Wide interior shot of a modest one-bedroom apartment living area in soft morning light", false],
  ["you were 27 years old earning $46,000 a year", "Flashback medium shot of @You at age twenty-seven seated at a small table reviewing a $46,000 salary pay stub", true],
  ["your groceries were $320 and your used compact car payment was $240", "Close-up B-Roll shot of a grocery list totaling $320 alongside a $240 compact car payment slip", false],
  ["for four years you spent Saturday mornings doing inventory audits for a local hardware distributor", "Flashback medium shot of @You counting shelves during a Saturday morning hardware distributor inventory audit", true],
  ["when a sharp market downturn", "Wide shot of a calm home workspace in daylight as a market chart on a screen shows a sharp downturn", false],
  ["you set your laptop aside", "Wide shot of a calm home kitchen and laundry room doorway in bright Saturday morning light", false],
  ["you pick up your socket wrench align the new pump with the mounting bracket and tighten the first bolt", "First-person POV of @You's hand holding a socket wrench and aligning a pump bracket inside a washer cabinet", true],
];

export function styleExamples(knownNames: string[], storyText = ""): string {
  const you = knownNames.some((name) => name.toLowerCase() === "you");
  const sameStory = /\bGarrett\b/.test(storyText);
  const rename = (text: string) => (sameStory ? text : text.replace(/\bGarrett\b/g, "Marcus"));
  const rows = REFERENCE_PAIRS.filter(([, , needsYou]) => you || !needsYou).map(
    ([line, prompt]) => `- line: "${rename(line)}"\n  prompt: ${rename(prompt)}`,
  );
  const note = sameStory
    ? "These pairs come from the user's approved file for this same video: match this exact style, framing mix and level of detail."
    : 'These pairs come from the user\'s approved file for another video: match the style, framing mix and level of detail, never its objects or numbers. "Marcus" is a placeholder: never write it, use the names in THIS story.';
  return `STYLE EXAMPLES (line -> prompt). ${note}\n${rows.join("\n")}`;
}

/** Tỷ lệ khung hình theo file mẫu, đổi ra số cảnh của lô này. */
export function shotQuota(count: number): string {
  if (count < 8) return "";
  const share = (part: number) => Math.max(1, Math.round((count * part) / 177));
  return `SHOT MIX FOR THIS BATCH of ${count} scenes (from the user's file): about ${share(100)} close-up B-Roll, ${share(29)} medium shots, ${share(15)} wide interior/exterior/establishing shots, ${share(7)} over-the-shoulder, ${share(4)} first-person POV, and about ${share(21)} scenes with the "Flashback " prefix (mostly medium or wide shots) when the batch tells backstory, none if it does not. Show the narrator (@You) in at most ${share(36)} scenes; every other line is B-Roll, a wide shot or another named person.`;
}

export function buildSceneRequest(args: {
  tasks: SceneTask[];
  knownNames: string[];
  bible?: StoryBible | null;
  maxOutputTokens: number;
  temperature: number;
  masterScript?: string;
  /** Cửa sổ ngữ cảnh đã cắt sẵn (ưu tiên hơn masterScript). */
  contextWindow?: string;
  topic?: string;
  protagonist?: string;
  preferFallbackModel?: boolean;
}): GenerateRequest {
  const systemText = systemForScenes(Boolean(args.bible));
  const master = args.masterScript?.trim() ? clipMasterScript(args.masterScript) : null;
  const context = args.contextWindow?.trim();
  const promptText = [
    args.topic?.trim() ? `VIDEO TOPIC: ${args.topic.trim()}` : "",
    `ROSTER (names only, no appearance): ${args.knownNames.join(", ") || "(discover from the sources)"}`,
    args.protagonist?.trim() ? `PROTAGONIST NAME (locked token, no appearance): ${args.protagonist.trim()}` : "",
    args.knownNames.some((name) => name.toLowerCase() === "you")
      ? 'NARRATOR: the narration is second person, and "You" is a roster character with a reference image. Show @You only when THIS scene\'s line has you physically doing something visible; otherwise the line is B-Roll of the object it talks about. When @You is on camera use one of: "Medium shot of @You ...", "Over-the-shoulder shot from behind @You ...", or "First-person POV of @You\'s hand ...". List "You" in visible_cast then. Never replace @You with "a hand", "a person" or "the protagonist". Do not write any skin color or hex code: code adds it after "@You\'s hand".'
      : "",
    context
      ? `STORY CONTEXT WINDOW (spatial anchor only. Do not depict actions from scenes you are not writing.):\n${context}`
      : master
        ? `MASTER_SCRIPT (spatial anchor only. Do not depict actions from scenes you are not writing.):\n${master.text}`
        : "",
    bibleBlock(args.bible),
    `Write exactly ${args.tasks.length} scene object(s), one per scene_id: ${args.tasks.map((task) => task.sceneId).join(", ")}. Never repeat a scene_id. Skip nothing.`,
    styleExamples(args.knownNames, [context ?? "", master?.text ?? "", ...args.tasks.map((task) => task.source)].join("\n")),
    args.tasks.some((task) => task.plan)
      ? "Each scene below carries a PLAN line from the storyboard planner who read the whole script: use exactly that opener, Flashback prefix and subject."
      : shotQuota(args.tasks.length),
    `Each prompt: ${PROMPT_TARGET_WORDS} English words (hard limit ${PROMPT_MIN_WORDS}-${PROMPT_MAX_WORDS}), one phrase, no ending period, no light or style words — count before answering.`,
    args.tasks.map((task) => renderTask(task, args.knownNames)).join("\n\n"),
  ]
    .filter(Boolean)
    .join("\n\n");
  const sceneIds = args.tasks.map((task) => task.sceneId);
  const maxOutputTokens = outputBudget(sceneIds.length, args.maxOutputTokens);
  const inputTokens = estimateInputTokens(systemText, promptText);
  const outputTokens = expectedOutput(sceneIds.length);
  return {
    kind: "scenes",
    systemText,
    promptText,
    responseSchema: sceneSchemaFor(sceneIds),
    maxOutputTokens,
    temperature: args.temperature,
    sceneIds,
    tasks: args.tasks,
    estimatedTokens: inputTokens + outputTokens,
    estimatedInputTokens: inputTokens,
    estimatedOutputTokens: outputTokens,
    preferFallbackModel: args.preferFallbackModel,
  };
}

export function buildBibleRequest(args: {
  digest: string;
  knownNames: string[];
  maxOutputTokens: number;
}): GenerateRequest {
  const systemText = SYSTEM_BIBLE;
  const promptText = [
    `ROSTER: ${args.knownNames.join(", ") || "(none yet)"}`,
    "SCENE DIGEST:",
    args.digest,
  ].join("\n\n");
  return {
    kind: "bible",
    systemText,
    promptText,
    responseSchema: BIBLE_RESPONSE_SCHEMA,
    maxOutputTokens: args.maxOutputTokens,
    temperature: 0.2,
    sceneIds: [],
    tasks: [],
    estimatedTokens: estimateTokens(systemText, promptText, args.maxOutputTokens),
    estimatedInputTokens: estimateInputTokens(systemText, promptText),
    estimatedOutputTokens: Math.ceil(args.maxOutputTokens * 0.5),
  };
}

export function bibleDigest(scenes: { sceneId: string; title: string; source: string }[]): string {
  const blocks = scenes.map((scene) => {
    const action =
      scene.source
        .split("\n")
        .map((line) => line.trim())
        .find((line) => line && !/^(?:cảnh|canh|scene|int\.|ext\.)/i.test(line) && !/:\s+\S/.test(line)) ??
      scene.title;
    return `[${scene.sceneId}] ${scene.title}\n${action}`;
  });
  let text = blocks.join("\n\n");
  if (text.length > 24_000) text = `${text.slice(0, 24_000)}\n…`;
  return text;
}

export function extractJson(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new Error("Phản hồi không phải JSON.");
  }
}

function asStringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  if (typeof value === "string") {
    return value
      .split(/[,|/]/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

export function parseScenePayload(text: string): SceneDraft[] {
  const data = extractJson(text) as { scenes?: unknown };
  if (!data || typeof data !== "object" || !Array.isArray(data.scenes)) {
    throw new Error("JSON thiếu mảng scenes.");
  }
  return data.scenes.map((row) => {
    const record = (row ?? {}) as Record<string, unknown>;
    return {
      scene_id: String(record.scene_id ?? record.sceneId ?? "").trim(),
      title: String(record.title ?? "").trim(),
      environment: String(record.environment ?? "").trim(),
      prompt: String(record.prompt ?? "").trim(),
      visible_cast: asStringArray(record.visible_cast ?? record.visibleCast),
      source_anchor: String(record.source_anchor ?? record.sourceAnchor ?? "").trim(),
      camera_angle: String(record.camera_angle ?? record.cameraAngle ?? "").trim(),
      shot_sequence: String(record.shot_sequence ?? record.shotSequence ?? "").trim(),
      visual_action: String(record.visual_action ?? record.visualAction ?? "").trim(),
    };
  });
}

/** Lấy các object hoàn chỉnh trong mảng "scenes" của một JSON bị cắt giữa chừng. */
export function salvageScenes(text: string): SceneDraft[] {
  const start = text.indexOf("[", Math.max(0, text.indexOf('"scenes"')));
  if (start < 0) return [];
  const rows: string[] = [];
  let depth = 0;
  let begin = -1;
  let inString = false;
  let escaped = false;
  for (let index = start + 1; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "{") {
      if (depth === 0) begin = index;
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0 && begin >= 0) {
        rows.push(text.slice(begin, index + 1));
        begin = -1;
      }
    } else if (char === "]" && depth === 0) break;
  }
  const out: SceneDraft[] = [];
  for (const row of rows) {
    try {
      out.push(...parseScenePayload(`{"scenes":[${row}]}`));
    } catch {
      /* bỏ hàng hỏng */
    }
  }
  return out;
}

export function parseBiblePayload(text: string): StoryBible {
  const data = extractJson(text) as { characters?: unknown; locations?: unknown };
  const characters = Array.isArray(data.characters)
    ? data.characters.map((row) => {
        const record = row as Record<string, unknown>;
        return { name: String(record.name ?? "").trim(), note: String(record.note ?? "").trim() };
      }).filter((row) => row.name)
    : [];
  const locations = Array.isArray(data.locations)
    ? data.locations.map((row) => {
        const record = row as Record<string, unknown>;
        return {
          name: String(record.name ?? "").trim(),
          lighting: String(record.lighting ?? "").trim(),
        };
      }).filter((row) => row.name && row.lighting)
    : [];
  if (!locations.length) throw new Error("Story bible thiếu địa điểm và ánh sáng.");
  return { characters, locations };
}

/** Gemini 4.x dùng thinkingLevel; AI Studio đặt LOW và bỏ maxOutputTokens/temperature cho mọi model. */
export function isThinkingGemini(model: string): boolean {
  return /^gemini-4/i.test(model.trim());
}

export function buildGeminiBody(request: GenerateRequest, model = ""): Record<string, unknown> {
  const generationConfig: Record<string, unknown> = {
    responseMimeType: "application/json",
    responseJsonSchema: request.responseSchema,
  };
  if (isThinkingGemini(model)) generationConfig.thinkingConfig = { thinkingLevel: "LOW" };
  return {
    contents: [{ role: "user", parts: [{ text: request.promptText }] }],
    systemInstruction: { parts: [{ text: request.systemText }] },
    generationConfig,
  };
}
