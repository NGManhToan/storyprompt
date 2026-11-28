import type { ShotCount, ShotTask } from "../../core/script/shots.js";
import { autoShotCount } from "../../core/script/shots.js";
import type { StreamEvent } from "./gemini.js";

/** Gemini giả cho test/e2e (STORYPROMPT_ASSISTANT_MOCK=1 hoặc STORYPROMPT_SCRIPT_MOCK=1): không gọi mạng. */
const PARAGRAPH =
  "You open the banking app and read the balance line by line while your brother-in-law parks the new SUV at the curb and asks about the APR on your old truck note.";

export function mockScriptText(part: number): string {
  const titles = part === 2 ? ["movement three, the compounding foundation.[delay=0.8s]", "movement four, the present day audit.[delay=0.8s]"] : ["movement one, the trigger.[delay=0.8s]", "movement two, the systemic squeeze.[delay=0.8s]"];
  const open = part === 2 ? "" : "At one fifteen on Thursday, your brother-in-law parks a financed truck in the driveway. The note runs eighty four months at nine point two percent.\n\n";
  const body = titles.map((title) => `${title}\n\n${Array.from({ length: 6 }, () => PARAGRAPH).join("\n\n")}`).join("\n\n");
  return `${open}${body}${part === 2 ? "\n\nThe math behind autonomy is never about accumulating numbers for display." : ""}`;
}

export async function* mockScriptStream(part: number, expandFrom: string): AsyncGenerator<StreamEvent> {
  const text = expandFrom ? `${expandFrom.trim()}\n\n${PARAGRAPH} ${PARAGRAPH}` : mockScriptText(part);
  yield { model: "mock-script" };
  for (let index = 0; index < text.length; index += 160) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    yield { text: text.slice(index, index + 160) };
  }
  yield { inputTokens: 0, outputTokens: 0 };
}

export function mockShots(tasks: ShotTask[], count: ShotCount): string {
  const frames = ["Wide shot of", "Medium shot of", "Point-of-view detail shot of", "Over-the-shoulder shot behind"];
  return JSON.stringify({
    scenes: tasks.map((task) => {
      const n = count === "auto" ? autoShotCount(task.scene.source) : count;
      const cast = task.visibleCast?.length ? task.visibleCast : [];
      const who = cast.length ? cast.map((name) => `@${name}`).join(" and ") : "the kitchen counter";
      return {
        scene_id: task.scene.sceneId,
        shots: Array.from({ length: n }, (_, index) => ({
          camera_angle: frames[index].replace(/ of$| behind$/, ""),
          visible_cast: cast,
          prompt: `${frames[index]} ${who} setting a porcelain cup down on a worn oak kitchen table beside stacked plates and a folded paper bill, shot ${index + 1} of the same quiet room, soft morning daylight from the side window.`,
        })),
      };
    }),
  });
}
