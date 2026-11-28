/*
 * Lời nhắc viết kịch bản: sao NGUYÊN VĂN từ server.ts của app AI Studio "Kịch bản fin"
 * (/api/generate-stream và /api/expand-script). Chỉ bọc thành hàm, không sửa chữ.
 */
export type PartInput = {
  topic: string;
  contentFocus?: string;
  contentFocusPart1?: string;
  contentFocusPart2?: string;
  previousScript?: string;
  part?: number;
  isReattempt?: boolean;
};

/** Dựng lời nhắc cho Phần 1, Phần 2, hoặc cả bài (part khác 1/2) theo mẫu userPrompt. */
export function buildScriptPrompt(input: PartInput, templateToUse: string, effectivePart1: string, effectivePart2: string): string {
  const { topic, contentFocus, contentFocusPart1, contentFocusPart2, previousScript, part, isReattempt } = input;
  let constructedPrompt = '';

    if (part === 1) {
      constructedPrompt = `Topic: ${topic}
Content_Focus (Part 1 Focus - Cold Open, Movement 1 & Movement 2):
${effectivePart1}

[PART 1 GENERATION: 2-SENTENCE COLD OPEN, MOVEMENT 1 & MOVEMENT 2 ONLY]
TARGET WORD COUNT: STRICTLY BETWEEN 1,500 AND 2,000 WORDS (Target: ~1,750–1,950 words).
CRITICAL EXPANSION MANDATE: Do NOT rush, summarize, pad with scenery, or lecture abstractly. Reach 1,500–2,000 words EXCLUSIVELY through granular arithmetic, itemized budgets, contract clauses, multi-turn dialogue, and sequential financial consequences across at least 18 to 22 fully developed paragraphs:

1. Mandatory 2-Sentence Cold Open (Placed BEFORE Movement 1 Title):
   - Place a high-impact 2-sentence Cold Open (~45–60 words) at the VERY TOP of the script, BEFORE the standalone Movement 1 title line.
   - Sentence 1: Concrete Anchor & Immediate Rupture (Exact minute, day of the week, functional setting, and sudden shock or physical action from Content_Focus).
   - Sentence 2: The Core Financial Stakes (The exact contractual trap, debt figure, or immediate consequence in raw unrounded numbers).
   - Follow with ONE blank line, then the standalone lowercase Movement 1 title line ending with .[delay=0.8s], then ONE blank line.
   - Begin Movement 1 immediately with the chronological scene setup (e.g., "Minutes earlier, you were sitting/standing...") actively interacting with a financial tool, screen, or document. Do NOT repeat the Cold Open sentences verbatim.
2. ZERO Scenery & Sensory Padding (Strict Action, Dialogue & Math Only):
   - ABSOLUTELY FORBIDDEN throughout the ENTIRE script (cold open, body, transitions): NEVER describe sunlight angles, shadows, sky colors, weather, wind, blowing leaves, grass texture, distant noises (lawnmowers, traffic hum), creaking floorboards, room temperature, dust, drink aromas, or lingering sensory details of inanimate objects.
   - Every single sentence MUST carry functional story weight: a financial number, a contract clause, a spoken line of dialogue, an account transaction, or a direct physical action tied to the conflict.
   - BAN ON ABSTRACT PREACHING & EMOTION ADJECTIVES ("frantic rhythm", "wave of panic", "paralyzing dread", "breathless horror", "crushing realization", "rising hysteria", "agony", "discard the husk"). Convey human tension through raw mechanical facts, unrounded numbers, and direct spoken words.
3. Grounded Characters & Humility:
   - "You" is an ordinary person who built a financial moat through boring, unglamorous subtraction—and who has made real financial mistakes along the way.
   - Peers/relatives in Content_Focus are capable, hardworking people trapped by fixed contractual obligations, never cartoon villains or hysterical caricatures.
4. Chronological Forward-Flow, Setting Purity, Logic & Math Verification:
   - 100% fluent English narration (translate/adapt any non-English phrases in Content_Focus). Strictly second-person ("You" / "Your").
   - Immediately following the 2-sentence Cold Open, time moves forward in one direction strictly inside the exact world of Content_Focus without decorative descriptions. Ensure physical causality and multi-year timelines are strictly logical.
   - Verify every sum, subtraction, division, remaining balance, and financial number so all arithmetic matches 100%.
5. Generate strictly:
   - Pre-Title Cold Open (2 sentences, ~45–60 words, placed BEFORE Movement 1 title).
   - Movement 1: The Trigger & Immediate Contrast (~800–950 words, min 8–10 paragraphs):
     * Movement 1 Title line MUST be lowercase on its own standalone line ending with .[delay=0.8s]
     * Immediate chronological scene setup ("Minutes earlier..."), incoming message/call/encounter from Content_Focus, polite unbothered response from "You", and detailed breakdown of the peer's financial reality and contractual trap (exact salary, loan terms, tax drag, fixed overhead, and a grounded past encounter).
   - Movement 2: The Systemic Squeeze & The Cheap Tuition (~950–1,150 words, min 10–12 paragraphs):
     * Movement 2 Title line MUST be lowercase on its own standalone line ending with .[delay=0.8s]
     * How the same financial pressure impacts surrounding peers or family members in Content_Focus (specific bills, automated rejections, side shifts).
     * A grounded vocational mentor scene with a short, laconic truth about buying back daylight.
     * A personal financial mistake or FOMO detour ("cheap tuition") that humbled "You" and cemented permanent investment discipline.
6. DO NOT write Movement 3, Movement 4, or the Outro yet. End Part 1 seamlessly right after Movement 2.
7. Audio Cleanliness & TTS Phonetics: Format ALL acronyms, letter codes, numbers, and timestamps in pure space-separated spoken words with ZERO digits, ZERO hyphens, and NO bare trailing single-letter vowels ("ay em", "pee em", "double you", "you ess bee", "es you vee", "ay pee are", "four oh one k", "Roth eye are ay", "aych ess ay", "high-yield savings", "aych oh ay", "Cobra", "eye dee badge", "fy kuh" or "payroll taxes", "el see dee", "el ee dee", "ay cee ay", "pee eye tee eye", "i r s", "package four twelve", "eight oh three ay em", "three fifteen pee em"). Spell out "automated clearing house" in full and replace technical words like "sqlite" with "local database". Never run acronyms together with other words.

Output ONLY the continuous spoken narrative script for the 2-sentence Cold Open, Movement 1, and Movement 2 (between 1,500 and 2,000 words). No markdown bullet points, no structural outlines, and no meta-commentary.`;
    } else if (part === 2) {
      constructedPrompt = `Topic: ${topic}
Content_Focus (Part 2 Focus - Movement 3, Movement 4 & Sovereign Resolution):
${effectivePart2}

[PART 2 GENERATION: MOVEMENT 3, MOVEMENT 4 & SPOKEN OUTRO ONLY]
TARGET WORD COUNT: STRICTLY BETWEEN 1,500 AND 2,000 WORDS (Target: ~1,650–1,900 words).
Continue seamlessly from the previous narrative established in Part 1 below. Maintain identical characters, setting, spatial geometry, props, voice ("You"/"Your"), logical physical causality, and 100% aligned multi-year dates/ages and forward chronological continuity. Reach 1,500–2,000 words EXCLUSIVELY through granular arithmetic, itemized budgets, multi-turn dialogue, and functional actions across at least 15 to 19 fully developed paragraphs (ZERO scenery or atmospheric filler):

---
PREVIOUS SCRIPT CONTEXT (PART 1 - COLD OPEN, MOVEMENTS 1 & 2):
"""
${previousScript || ''}
"""
---

Generate the complete spoken continuation in natural, immersive ENGLISH strictly adhering to the architectural rules:

1. ZERO Scenery & Sensory Padding, Setting Purity & Math Verification:
   - ABSOLUTELY FORBIDDEN: NEVER describe sunlight angles, shadows, sky colors, weather, wind, blowing leaves, grass, distant noises, creaking floors, room temperature, dust, drink aromas, or decorative details of inanimate objects. Every sentence must carry concrete numbers, contract terms, spoken dialogue, or functional actions. Zero emotion adjectives and zero abstract lecturing.
   - SETTING PURITY & PHYSICAL LOGIC: Stay 100% faithful to the exact setting, time of day progression, logical causality, and physical props of Content_Focus and Part 1 without decorative descriptions or repeated imagery. NEVER inject unrelated scenes (such as office ThinkPad shutdowns, hardware courier returns, or corporate badge drawers) unless they explicitly appear in Content_Focus.
   - STRICT ARITHMETIC ACCURACY: Double-check every sum, subtraction, division, remaining cash balance, and runway calculation so itemized monthly expenses equal the stated burn rate, remaining cash balances match exact deductions, and dividing the liquid cash reserve by that burn rate produces the exact stated number of months.
2. Generate strictly:
   - Movement 3: The Compounding Foundation & The Crossover Milestone (~800–950 words, min 8–10 paragraphs):
     * Movement 3 Title line MUST be lowercase on its own standalone line ending with .[delay=0.8s]
     * Origin decade: exact starting wage, line-by-line baseline budget, and keeping overhead flat.
     * Unglamorous DIY maintenance and auxiliary weekend income routed directly into a taxable brokerage bridge account.
     * Maximizing tax-advantaged accounts (four oh one k, Roth eye are ay, aych ess ay) and surviving a major market downturn without selling.
     * The exact statistical crossover milestone where portfolio distributions surpassed verified monthly living costs (ensure dates and ages align 100% with Movement 1 and Movement 2).
   - Movement 4: The Present-Day Audit & Sovereign Resolution (~700–850 words, min 7–9 paragraphs):
     * Movement 4 Title line MUST be lowercase on its own standalone line ending with .[delay=0.8s]
     * Advance chronologically AFTER Part 1 into the present-day audit of fixed monthly baseline expenses vs. liquid buffer and passive portfolio output.
     * Total stylistic invisibility (stealth wealth in action without preaching).
     * Checking an unscheduled calendar and executing the final mundane, functional closing actions established in Content_Focus with zero scenery fluff and zero repeated imagery from earlier movements.
     * The final narrative sentence of Movement 4 MUST end with a period and .[delay=1.1s]
3. Spoken Signature Outro:
   - Transition immediately after the final sentence and .[delay=1.1s] tag into this EXACT spoken signature outro:
     "The math behind autonomy is never about accumulating numbers for display; it is simply about shrinking the surface area where the world can hurt you. If this essay gave you a quiet space to reflect today, a like helps this work find others walking the same quiet path.[delay=0.7s]
I'd value reading your perspective below: [Insert 1 context-specific, gritty dilemma question directly tailored to the topic's numbers].
Subscribe to join me for the next essay. Until then, protect your energy, and own your mornings."
4. Audio Cleanliness & TTS Phonetics: Format ALL acronyms, letter codes, numbers, and timestamps in pure space-separated spoken words with ZERO digits, ZERO hyphens, and NO bare trailing single-letter vowels ("ay em", "pee em", "double you", "you ess bee", "es you vee", "ay pee are", "four oh one k", "Roth eye are ay", "aych ess ay", "high-yield savings", "aych oh ay", "Cobra", "eye dee badge", "fy kuh" or "payroll taxes", "el see dee", "el ee dee", "ay cee ay", "pee eye tee eye", "i r s", "package four twelve", "eight oh three ay em", "three fifteen pee em"). Spell out "automated clearing house" in full and replace technical words like "sqlite" with "local database". Never put [delay=...] tags on regular sentences inside the body text.

Output ONLY the continuous spoken narrative script for Movement 3, Movement 4, and the Outro (between 1,500 and 2,000 words). No markdown bullet points, no structural outlines, and no meta-commentary.`;
    } else {
      let reattemptBlock = '';
      if (isReattempt) {
        reattemptBlock = `\n[CRITICAL EXPANSION REATTEMPT - MINIMUM 3,000 WORDS MANDATORY]\nThe previous draft fell below 3,000 words. You MUST open with the mandatory 2-sentence Cold Open placed BEFORE the Movement 1 title line, and significantly expand each of the 4 Movements (at least 35–40 paragraphs total) EXCLUSIVELY through granular arithmetic, itemized budgets, multi-turn spoken dialogue with peers strictly within Content_Focus, a grounded vocational mentor scene, the personal "cheap tuition" FOMO mistake, the full compounding foundation & crossover milestone (with 100% aligned multi-year dates/ages), and the present-day solvency audit + functional closing actions—with ZERO scenery or atmospheric padding and ZERO repeated imagery. Total word count must strictly be between 3,000 and 4,000 words without injecting unrelated scenes.\n`;
      }

      constructedPrompt = templateToUse
        .replace(/\{\{Topic\}\}/g, topic)
        .replace(/\{\{Content_Focus\}\}/g, contentFocus || `${contentFocusPart1 || ''}\n${contentFocusPart2 || ''}`.trim());

      if (isReattempt && !constructedPrompt.includes('CRITICAL EXPANSION REATTEMPT')) {
        constructedPrompt = `${reattemptBlock}\n${constructedPrompt}`;
      }
    }


  return constructedPrompt;
}

export function buildExpandPrompt(input: { script: string; topic?: string; contentFocus?: string; instruction?: string }): string {
  const { script, topic, contentFocus, instruction } = input;
    const prompt = `You are the master narrative scriptwriter for @POVFinanceUS.
Here is the current draft of the video essay script:
Topic: ${topic}
Content Focus: ${contentFocus}

Current Script:
"""
${script}
"""

Instructions:
${instruction || 'Ensure the script opens with the mandatory 2-sentence Cold Open placed BEFORE the standalone Movement 1 title line (without repeating those sentences verbatim inside Movement 1), and significantly expand the depth, financial arithmetic, itemized budgets, multi-turn dialogue, and multi-year retrospective mechanics across all 4 movements so the total length strictly reaches 3,000 to 4,000 words—with ZERO scenery, weather, lighting, or sensory padding and ZERO repeated imagery. Keep all standalone movement titles and mandatory [delay=...] tags intact. Ensure strict second-person ("You"), verified arithmetic for monthly baseline burn rate, remaining cash balances, and runway, aligned multi-year dates/ages, space-separated zero-hyphen TTS phonetics (ay em, pee em, es you vee, ay pee are, four oh one k, Roth eye are ay, aych ess ay, eye dee badge, fy kuh, pee eye tee eye, automated clearing house, spelled-out numbers with no digits), the mandatory spoken signature outro, and no meta-commentary.'}

Return the complete expanded spoken script only.`;
  return prompt;
}
