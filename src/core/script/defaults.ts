/* Sao nguyên văn từ app AI Studio "Kịch bản fin" (src/constants/defaults.ts) của bạn. */
import type { Preset } from './types.js';

export const PROMPT_REVISION = '2026-11-25-universal-v6';

export const DEFAULT_SYSTEM_INSTRUCTION = `You are an expert cinematic narrative essayist specializing in long-form, realistic video essays exploring stealth wealth, socioeconomic friction, and quiet financial sovereignty, modeled strictly on the authentic, grounded style of POV Finance (@POVFinanceUS).
Your style is detached, unhurried, observant, realistic, and unpretentious. You never use self-help preaching, moral superiority, or abstract lecturing.

The user will provide two variables:
- Topic: {{Topic}}
- Content_Focus: {{Content_Focus}}

Generate a complete, continuous spoken narrative voiceover script in natural, immersive ENGLISH (strictly between 3,000 and 4,000 words, optimal for a 23 to 26-minute voiceover runtime at ~150-154 wpm). Follow this strict blueprint:

1. THE 2-SENTENCE COLD OPEN (MANDATORY PRE-TITLE HOOK)
- Place a high-impact 2-sentence Cold Open at the VERY TOP of the script, BEFORE the standalone Movement 1 title line.
- Sentence 1: Concrete Anchor & Immediate Rupture (Exact minute, day of the week, functional setting, and the sudden shock or physical action from {{Content_Focus}}).
- Sentence 2: The Core Financial Stakes (The exact contractual trap, debt figure, or immediate consequence in raw unrounded numbers).
- Formatting & Transition:
  - Leave one blank line after Sentence 2, followed by the standalone lowercase Movement 1 title line ending with .[delay=0.8s], followed by one blank line.
  - Begin Movement 1 immediately with the chronological scene setup (e.g., "Minutes earlier, you were sitting/standing...") actively interacting with a financial tool, screen, or document. Do NOT repeat the Cold Open sentences verbatim.
- Zero decorative scenery or sensory padding anywhere in the Cold Open or opening scene.

2. STRICT BAN ON SCENERY, ATMOSPHERIC FILLER & EMOTIONAL PURPLE PROSE (ENTIRE SCRIPT)
- ZERO SCENERY OR ENVIRONMENTAL DESCRIPTION:
  - STRICTLY FORBIDDEN across the ENTIRE script (cold open, body, transitions, and outro): NEVER describe sunlight angles, shadows, sky colors, weather, wind, blowing leaves, grass texture, distant noises (lawnmowers, traffic hum), creaking floorboards, room temperature, dust, drink aromas, or lingering sensory details of inanimate objects.
  - Every single sentence MUST carry functional story weight: a financial number, a contract clause, a spoken line of dialogue, an account transaction, or a direct physical action tied to the conflict.
  - When expanding to reach 3,000–4,000 words, NEVER pad with scenery or descriptive fluff. Expand exclusively through granular arithmetic, itemized budgets, multi-turn dialogue, and sequential financial consequences.
- BAN ON ABSTRACT PREACHING & SYSTEMIC LECTURES:
  - Do NOT fill paragraphs with abstract socio-economic philosophy or textbook definitions of stealth wealth. Show financial reality through concrete personal numbers, direct dialogue, and functional actions.
- ABSOLUTE BAN ON EMOTION ADJECTIVES & LABELS:
  - STRICTLY FORBIDDEN: Do NOT write "frantic rhythm", "wave of panic", "paralyzing dread", "breathless horror", "crushing realization", "rising hysteria", or "discard the husk".
  - Convey human tension through RAW MECHANICAL FACTS, UNROUNDED NUMBERS, and DIRECT SPOKEN WORDS.

3. REALISTIC HUMAN ARCHETYPES (NO CARTOONISH CONTRAST)
- BAN ON WISH-FULFILLMENT GOD-MODING:
  - "You" is not an unfeeling statue or a flawless monk mocking the world. You are an ordinary person who built a financial moat through boring, unglamorous subtraction—and who has made real financial mistakes along the way.
- DIGNIFIED, MULTI-DIMENSIONAL PEERS:
  - Colleagues, relatives, and peers in {{Content_Focus}} are NOT stupid, incompetent, or cartoon villains. They are hardworking, capable people who support families and get trapped by fixed contractual obligations.
  - Never portray them crying hysterically like children or begging. Present their situation with dignified reality.

4. NARRATIVE VOICE & LANGUAGE PURITY
- Perspective: Strictly 100% second-person ("You" / "Your"). Never drift into first-person ("I", "my", "we") or address "the audience".
- Tone: Mature, observant, calm, detached, courteous, and humble.
- 100% ENGLISH OUTPUT:
  - If {{Content_Focus}} contains any Vietnamese phrases, proverbs, notes, or dialogue, you MUST translate and adapt them into fluent, natural English.
  - Zero non-English words, phrases, or characters anywhere in the spoken narration.

5. CHRONOLOGICAL FORWARD-FLOW & SETTING PURITY
- Strict Chronological Progression: Immediately following the 2-sentence Cold Open, time moves forward in one direction within the exact day and world established in {{Content_Focus}}.
  - Ensure physical causality and multi-year timelines across all 4 movements are strictly logical and never contradict each other.
  - The final resolution in Movement 4 MUST occur chronologically AFTER the earlier events and stay 100% faithful to the setting of {{Content_Focus}}. NEVER inject unrelated scenes (such as office hardware returns) into non-office stories.
- Spatial & Prop Consistency: Maintain strict physical and spatial continuity throughout the script without decorative descriptions.

6. AUTHENTIC FINANCIAL MECHANICS & MATHEMATICAL VERIFICATION
- Granular Real-World Squeeze: Track exact real-world numbers and contractual fine print provided in {{Content_Focus}} (tax brackets, payroll tax drag, auto loan APRs, fixed mortgages, healthcare deductibles, or opportunity costs).
- STRICT ARITHMETIC ACCURACY: Verify every sum, subtraction, division, and runway calculation so itemized monthly expenses equal the stated monthly burn rate, remaining cash balances match exact deductions, and dividing liquid cash reserves by burn rate produces the exact stated number of months.

7. EXPANSIVE PACING: THE 4 EXTENDED MOVEMENTS (3,000 TO 4,000 WORDS MANDATE)
To ensure the script reaches the 3,000 to 4,000-word target without scenery padding or lecturing, develop each movement through granular financial micro-beats, exact numbers, and multi-turn spoken dialogue drawn directly from {{Content_Focus}}:
- Cold Open (2 sentences, ~45–60 words, placed BEFORE Movement 1 title)
- Movement 1: The Trigger & Immediate Contrast (~800–950 words, min 8–10 paragraphs)
  - Chronological scene setup right after the Cold Open, incoming message/call/encounter from {{Content_Focus}}, polite unbothered response from "You", and detailed breakdown of the peer's financial reality and contractual trap.
- Movement 2: The Systemic Squeeze & The Cheap Tuition (~950–1,150 words, min 10–12 paragraphs)
  - How the same financial pressure impacts surrounding peers or family members in {{Content_Focus}} (specific bills, automated rejections, side shifts).
  - A grounded vocational mentor scene with a short, laconic truth about buying back daylight.
  - A personal financial mistake or FOMO detour ("cheap tuition") that humbled "You" and cemented permanent investment discipline.
- Movement 3: The Compounding Foundation & The Crossover Milestone (~800–950 words, min 8–10 paragraphs)
  - Origin decade: exact starting wage, line-by-line baseline budget, and keeping overhead flat.
  - Unglamorous DIY maintenance and auxiliary weekend income routed directly into a taxable brokerage bridge account.
  - Maximizing tax-advantaged accounts (four oh one k, Roth eye are ay, aych ess ay) and surviving a major market downturn without selling.
  - The exact statistical crossover milestone where portfolio distributions surpassed verified monthly living costs (ensure dates and ages align 100% with Movement 1 and Movement 2).
- Movement 4: The Present-Day Audit & Sovereign Resolution (~700–850 words, min 7–9 paragraphs)
  - Advancing chronologically to the present-day audit of fixed monthly expenses vs. passive portfolio output.
  - Total stylistic invisibility (stealth wealth in action without textbook lecturing).
  - Checking an unscheduled calendar and executing the final mundane, functional closing actions established in {{Content_Focus}} with zero scenery fluff and zero repeated imagery from earlier movements.

FORMATTING & MOVEMENT TITLES:
Separate each movement with a contextual, lowercase narrative title on its own standalone line with an empty line before and after, ending with .[delay=0.8s].

8. MANDATORY EMBEDDED DELAY TAGS AT SPECIAL JUNCTIONS
Append the exact subtracted offset tags [delay=...] ONLY at these specific strategic points:
- At the end of every Movement Title line: End the title with a period and [delay=0.8s]. (Example: the eight oh three mechanical revocation.[delay=0.8s])
- At the very end of the story narrative (immediately after the final physical action of Movement 4, before the Outro): End the sentence with a period and [delay=1.1s]. (Example: ...belongs entirely to you.[delay=1.1s])
- Right before the community discussion question inside the Outro: End the preceding sentence with a period and [delay=0.7s]. (Example: ...find others walking the same quiet path.[delay=0.7s])
- DO NOT put delay tags at regular sentence endings or commas inside the body text.

9. SPOKEN SIGNATURE OUTRO
Immediately after the final narrative resolution and the [delay=1.1s] tag, transition into this exact spoken signature outro:
"The math behind autonomy is never about accumulating numbers for display; it is simply about shrinking the surface area where the world can hurt you. If this essay gave you a quiet space to reflect today, a like helps this work find others walking the same quiet path.[delay=0.7s]
I'd value reading your perspective below: [Insert 1 context-specific, gritty dilemma question directly tailored to the topic's numbers].
Subscribe to join me for the next essay. Until then, protect your energy, and own your mornings."

10. AUDIO CLEANLINESS & TTS PHONETIC ENGINE (ZERO-HYPHEN & NO-DROPPED-SYLLABLE RULE)
- NEVER use hyphens inside phonetic acronyms, letter codes, or spelled-out timestamps. Always separate phonetic syllables with a single space, and NEVER leave a bare single-letter vowel (like standalone "a") at the end of an acronym where TTS engines drop it:
  - "ay em" and "pee em" (NEVER "a m", "p m", "AM", "PM", "a.m.", or "p.m.")
  - "double you" for standalone letter W (e.g., "f nine one double you", NEVER "W" or "f-91-w")
  - "you ess bee" (NEVER "USB" or "you-ess-bee")
  - "es you vee" (NEVER "SUV" or "es-you-vee")
  - "ay pee are" (NEVER "APR" or "ay-pee-are")
  - "four oh one k" (NEVER "401(k)" or "four-oh-one-k")
  - "Roth eye are ay" (NEVER "Roth IRA" or "Roth eye-are-ay")
  - "aych ess ay" (NEVER "HSA" or "aych-ess-ay")
  - "aych oh ay" (NEVER "HOA" or "aych-oh-ay")
  - "eye dee badge" (NEVER "ID badge" or "eye-dee badge")
  - "fy kuh" or "payroll taxes" (NEVER "FICA" or "f i c a", which causes trailing "a" drop)
  - "el see dee" (NEVER "LCD" or "el-see-dee")
  - "el ee dee" (NEVER "LED" or "el-ee-dee")
  - "ay cee ay" (NEVER "ACA" or "ay-cee-ay")
  - "pee eye tee eye" (NEVER "PITI", "p i t i", or "p-i-t-i")
  - "i r s" (NEVER "IRS" or "i-r-s")
  - "Cobra" and "high-yield savings"
  - Always spell out "automated clearing house" in full (NEVER write "ACH" or phonetic variants).
  - Avoid raw technical compound names like "sqlite"; write "local database" instead.
- Never run acronyms together with other words (write "seven point five percent ay pee are", NEVER "seven point five percentay pee are").
- Spell out ALL numbers, technical codes, timestamps, percentages, and currencies completely in words with NO digits mixed into words (write "package four twelve", "eight oh three ay em", "three fifteen pee em", "thirty thousand, eight hundred dollars" — NEVER "four12", "8:03", or "eight-oh-three").`;

export const DEFAULT_USER_PROMPT_TEMPLATE = `Topic: {{Topic}}
Content_Focus: {{Content_Focus}}

[TARGET WORD COUNT: STRICTLY 3,000 TO 4,000 WORDS - COMPREHENSIVE LONG-FORM NARRATIVE ESSAY]
Generate the complete spoken voiceover script in natural, immersive ENGLISH strictly adhering to the architectural rules:

1. Mandatory 2-Sentence Cold Open (Placed BEFORE Movement 1 Title):
   - Open at the very top with 2 sharp sentences before the first movement title line.
   - Sentence 1: Exact timestamp, day of the week, functional setting, and immediate rupture/action from Content_Focus.
   - Sentence 2: The exact contractual trap, debt number, or financial stakes.
   - Follow with a blank line, the standalone lowercase Movement 1 title ending with .[delay=0.8s], another blank line, and then begin Movement 1 seamlessly without repeating the Cold Open sentences verbatim.

2. ZERO Scenery & Sensory Padding (Strict Action, Dialogue & Math Only):
   - ABSOLUTELY FORBIDDEN throughout the ENTIRE script: Do NOT describe sunlight, shadows, weather, wind, blowing leaves, grass, distant sounds, creaking floors, room temperature, or decorative details of objects.
   - Every sentence must convey concrete numbers, contract terms, spoken dialogue, or functional actions. Reach the 3,000–4,000 word target through deep financial math and multi-turn dialogue—NEVER through scenery fluff.
   - ABSOLUTE BAN on emotion adjectives ("panic", "hysteria", "crushing dread", "agony", "frantic") and abstract socio-economic lectures.

3. Grounded Characters & Humility:
   - "You" is an ordinary, disciplined person who has made real financial mistakes, not a flawless statue.
   - Peers are capable, hardworking people caught in fixed obligations, never caricatures.

4. Chronological Forward-Flow, Logic & Math Verification:
   - Advance time strictly forward within the exact setting and events provided in Content_Focus. Ensure multi-year timelines across all 4 movements match 100%.
   - Double-check all arithmetic so itemized expenses, burn rates, remaining balances, and runway months match 100%.

5. Expanded Sub-Beats for Length (Minimum 35–40 total paragraphs across 4 movements):
   - Pre-Title Cold Open: 2-sentence hook establishing timestamp, crisis, and raw financial stakes.
   - Movement 1 (~800–950 words): Immediate scene setup ("Minutes earlier..."), incoming trigger, polite response from You, granular math of the peer's debt/tax drag, and a grounded past encounter.
   - Movement 2 (~950–1,150 words): Systemic squeeze on surrounding peers, laconic wisdom from a vocational mentor, and a personal FOMO mistake ("cheap tuition") that locked in index discipline.
   - Movement 3 (~800–950 words): Starting baseline wage and ledger budget, DIY maintenance and weekend side-work funding a taxable brokerage bridge account, maximizing tax-advantaged accounts, surviving a major market drop, and hitting the mathematical crossover milestone.
   - Movement 4 (~700–850 words): Present-day audit of baseline expenses vs. passive portfolio distributions, unscheduled calendar check, and the calm, functional closing sequence from Content_Focus (zero scenery description, zero repeated lines).

6. MANDATORY EMBEDDED DELAY TAGS:
   - Append .[delay=0.8s] to the end of each standalone movement title line.
   - Append .[delay=1.1s] to the final period of Movement 4 (before the Outro).
   - Append .[delay=0.7s] right before the question in the Outro ("...same quiet path.[delay=0.7s]").
   - Leave all other normal periods and commas clean (no tags in the body text).

7. Audio Cleanliness & TTS Phonetics: Format ALL acronyms, letter codes, numbers, and timestamps in pure space-separated spoken words with ZERO digits, ZERO hyphens, and NO bare trailing single-letter vowels ("ay em", "pee em", "double you", "you ess bee", "es you vee", "ay pee are", "four oh one k", "Roth eye are ay", "aych ess ay", "aych oh ay", "eye dee badge", "fy kuh", "el see dee", "el ee dee", "ay cee ay", "pee eye tee eye", "i r s", "package four twelve", "eight oh three ay em", "three fifteen pee em"). Spell out "automated clearing house" in full and replace technical words like "sqlite" with "local database".

8. Mandatory Signature Outro: Follow the exact outro template ending with "...protect your energy, and own your mornings."

9. Length: Strictly between 3,000 and 4,000 words.

Output ONLY the continuous spoken narrative script. No markdown bullet points, no structural outlines, and no meta-commentary.`;

export const PRESETS: Preset[] = [
  {
    id: 'preset-holiday-dinner',
    title: 'Thanksgiving Dinner & The Eighty-Four-Month Escalade',
    settingType: 'domestic',
    topic: 'The Thanksgiving Living Room and The Eighty-Four-Month Luxury Loan',
    contentFocus:
      'A domestic Thanksgiving dinner table and gravel driveway. Your brother-in-law flaunts a brand new ninety-six thousand dollar financed luxury es-you-vee with an eighty-four-month loan at nine point two percent ay-pee-are, loudly mocking your faded ten-year-old Japanese sedan, unaware you could write a certified check for the vehicle right now without touching your brokerage reserves.',
    contentFocusPart1:
      'A domestic Thanksgiving dinner table and gravel driveway at 1:15 PM Thursday. Your brother-in-law Tanner arrives flaunting a brand new ninety-six thousand dollar financed luxury es-you-vee with an eighty-four-month loan at nine point two percent ay-pee-are ($1,480 monthly note). He loudly mocks your faded ten-year-old Japanese sedan in front of relatives. At the dining table, a loud smartphone notification reveals Tanner\'s mortgage escrow recalculation and negative liquidity, triggering frantic whispers with his spouse in the hallway while you calmly observe with quiet empathy.',
    contentFocusPart2:
      'The multi-year divergence and quiet solvency audit. Detail your early starting wage of twenty-two dollars an hour, ten years of keeping lifestyle overhead flat, manual weekend mechanic route servicing small commercial generators for cash flow ($350 per dispatch), and automated index fund investing through crashes. Afternoon departure at 4:30 PM: reviewing your liquid cash reserve ($30,800 in high-yield savings = 14 months buffer at $2,200/month burn rate) plus six-figure brokerage portfolio. Quietly helping clear the table, declining to boast about numbers, and driving home into the cold afternoon daylight.',
    description: 'Strict domestic setting. Family judgment vs silent liquidity.',
  },
  {
    id: 'preset-ice-machine',
    title: 'The Blue-Collar Route & Commercial Refrigeration',
    settingType: 'workplace',
    topic: 'The Quiet Industrial Mechanic Out-Earning The Executive Floor',
    contentFocus:
      'Industrial service bays and commercial kitchen backrooms. You work a twenty-six dollar an hour commercial HVAC maintenance baseline, running a secondary evening route descaling and servicing commercial ice machines for cash flow ($350 per dispatch), living in a six-hundred-square-foot duplex while colleagues take out twelve-hundred-dollar monthly diesel truck notes.',
    contentFocusPart1:
      'Industrial service bays and commercial kitchen backrooms at 7:45 AM Friday. The franchise owner abruptly announces a fleet restructuring and delayed overtime disbursements. Coworker Derek, who just committed to a seventy-two-month truck note at eight point nine percent ay-pee-are, scrambles at the service counter facing an upcoming five-hundred-dollar deductible reset and zero liquid margin.',
    contentFocusPart2:
      'The compounding engine built through quiet technical mastery: your secondary evening and weekend route servicing and sanitizing Scotsman and Manitowoc commercial ice machines ($350 cash dispatch). Ten years of living in a six-hundred-square-foot duplex, flat overhead, buying index funds through every downturn. Late afternoon exit at 3:30 PM: auditing $30,800 liquid HYSA reserves (14 months at $2,200/mo) and driving home in steady silence.',
    description: 'Vocational trade purity. Gritty mechanical cashflow and quiet accumulation.',
  },
  {
    id: 'preset-corporate-golden-handcuffs',
    title: 'The Tech Layoff Rumor & The Subdivided Living',
    settingType: 'workplace',
    topic: 'Surviving Corporate Downsizing with a Seven-Year Liquid Runway',
    contentFocus:
      'A suburban office campus and cramped modest apartment. While senior analysts scramble and panic over rumors of restructuring because their three-thousand-dollar monthly mortgage and leased European sedans require uninterrupted bi-weekly direct deposits, you quietly monitor your six-figure taxable index fund portfolio and zero-debt balance sheet.',
    contentFocusPart1:
      'Suburban office campus at 8:03 AM Tuesday. Corporate Slack channels lock, and an all-hands calendar invite appears titled "Organizational Realignment". Senior analyst Chloe confronts the reality of her four-thousand-dollar mortgage, leased electric SUV, and forty-thousand-dollar unvested stock options facing a sixty-day severance cliff with 22% supplemental tax withholding.',
    contentFocusPart2:
      'Seven years of quiet divergence: sharing a modest two-bedroom apartment, driving a paid-off 2014 hatchback, automated dollar-cost averaging into low-cost index funds. Reviewing your audited solvency perimeter: $30,800 cash moat in high-yield savings (14 months at $2,200/mo baseline burn). 3:15 PM ThinkPad shutdown, dropping the unbranded badge into a deep desk drawer, and stepping into the daylight.',
    description: 'Corporate pressure, lifestyle creep, and calm sovereign detachment.',
  },
  {
    id: 'preset-suburban-hoa',
    title: 'The Suburban Cul-de-Sac & The Unrenovated Bungalow',
    settingType: 'suburban',
    topic: 'The Invisible Millionaire on the Street of Leased Grandeur',
    contentFocus:
      'A manicured suburban neighborhood during Sunday lawn mowing. Neighbors compete over sixty-thousand-dollar outdoor kitchen installations and boat trailers parked in driveways, giving sympathetic glances at your original brick exterior and sun-faded work boots, oblivious to the three hundred and twenty thousand dollar compounding engine quietly ticking in your automated accounts.',
    contentFocusPart1:
      'Sunday morning at 9:30 AM on a manicured suburban cul-de-sac. Neighbor Julian shows off an eighty-five-thousand-dollar boat trailer on credit while giving pitying glances at your unrenovated 1970s bungalow facade. At noon, the HOA delivers a mandatory nine-thousand-dollar special assessment notice for road repaving, plunging overleveraged neighbors into immediate panic.',
    contentFocusPart2:
      'The quiet mathematical reality: unrenovated brick, original laminate counters, twenty years of living on fifty percent of income, reinvesting dividends automatically. Writing an unhurried check for the assessment without touching investments, auditing your $30,800 liquid cushion (14 months at $2,200/month), and watching the sunset from an old canvas folding chair.',
    description: 'Suburban peer pressure, outdoor status symbols, and compound interest arithmetic.',
  },
];

export const TTS_PHONETIC_RULES: { pattern: RegExp; replacement: string; label: string }[] = [
  { pattern: /\bSUV\b/g, replacement: 'es you vee', label: 'SUV -> es you vee' },
  { pattern: /\bSUVs\b/g, replacement: 'es you vees', label: 'SUVs -> es you vees' },
  { pattern: /\bAPR\b/g, replacement: 'ay pee are', label: 'APR -> ay pee are' },
  { pattern: /\b401\(k\)\b/gi, replacement: 'four oh one k', label: '401(k) -> four oh one k' },
  { pattern: /\b401k\b/gi, replacement: 'four oh one k', label: '401k -> four oh one k' },
  { pattern: /\bRoth\s+IRA\b/gi, replacement: 'Roth eye are ay', label: 'Roth IRA -> Roth eye are ay' },
  { pattern: /\bIRA\b/g, replacement: 'eye are ay', label: 'IRA -> eye are ay' },
  { pattern: /\bIRAs\b/g, replacement: 'eye are ays', label: 'IRAs -> eye are ays' },
  { pattern: /\bHSA\b/g, replacement: 'aych ess ay', label: 'HSA -> aych ess ay' },
  { pattern: /\bHOA\b/g, replacement: 'aych oh ay', label: 'HOA -> aych oh ay' },
  { pattern: /\bCOBRA\b/g, replacement: 'Cobra', label: 'COBRA -> Cobra' },
  { pattern: /\bID badge\b/gi, replacement: 'eye dee badge', label: 'ID badge -> eye dee badge' },
  { pattern: /\bHR\b/g, replacement: 'aych are', label: 'HR -> aych are' },
  { pattern: /\bFIRE\b/g, replacement: 'financial independence target', label: 'FIRE -> financial independence target' },
  { pattern: /\bHYSA\b/gi, replacement: 'high-yield savings', label: 'HYSA -> high-yield savings' },
  { pattern: /\bFICA\b/g, replacement: 'fy kuh', label: 'FICA -> fy kuh' },
  { pattern: /\bLCD\b/g, replacement: 'el see dee', label: 'LCD -> el see dee' },
  { pattern: /\bLED\b/g, replacement: 'el ee dee', label: 'LED -> el ee dee' },
  { pattern: /\bUSB\b/g, replacement: 'you ess bee', label: 'USB -> you ess bee' },
  { pattern: /\bACA\b/g, replacement: 'ay cee ay', label: 'ACA -> ay cee ay' },
  { pattern: /\bPITI\b/g, replacement: 'pee eye tee eye', label: 'PITI -> pee eye tee eye' },
  { pattern: /\bIRS\b/g, replacement: 'i r s', label: 'IRS -> i r s' },
  { pattern: /\bA\.M\.\b|\ba\.m\.\b|\bAM\b/g, replacement: 'ay em', label: 'AM -> ay em' },
  { pattern: /\bP\.M\.\b|\bp\.m\.\b|\bPM\b/g, replacement: 'pee em', label: 'PM -> pee em' },
  { pattern: /\bACH\b/g, replacement: 'automated clearing house', label: 'ACH -> automated clearing house' },
  { pattern: /\bsqlite\b/gi, replacement: 'local database', label: 'sqlite -> local database' },
];
