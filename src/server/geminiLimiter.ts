import { DEFAULT_LIMITS } from "../core/laneLimits.js";
import { createScheduler, type Scheduler } from "../core/scheduler.js";
import type { UsageStore } from "./jobLanes.js";

/**
 * Một bộ hẹn giờ cho mỗi khóa Gemini trong cả tiến trình (trợ lý AI, viết kịch bản, phân cảnh, giọng đọc),
 * để các tính năng không vượt RPM/RPD free khi chạy cùng lúc. Bộ đếm ngày ghi chung tệp usage.json.
 */
export type GeminiLimits = { rpm: number; tpm: number; rpd: number };
export type Limiter = { acquire: (inputTokens: number, outputTokens?: number) => Promise<{ reconcile: (input: number, output: number) => void }> };

const cache = new Map<string, { scheduler: Scheduler; usage: UsageStore }>();

export function sharedLimiter(usage: UsageStore, usageKey: string, limits: Partial<GeminiLimits> = {}): Limiter {
  const want: GeminiLimits = {
    rpm: limits.rpm && limits.rpm > 0 ? limits.rpm : DEFAULT_LIMITS.gemini.rpm,
    tpm: limits.tpm && limits.tpm > 0 ? limits.tpm : DEFAULT_LIMITS.gemini.tpm,
    rpd: limits.rpd && limits.rpd > 0 ? limits.rpd : DEFAULT_LIMITS.gemini.rpd,
  };
  const id = `${usageKey}|${want.rpm}|${want.tpm}|${want.rpd}`;
  let entry = cache.get(id);
  if (!entry || entry.usage !== usage) {
    const day = usage.load(usageKey);
    entry = {
      usage,
      scheduler: createScheduler({ ...want, tpmInputOnly: true, dayKey: day.dayKey, dayCount: day.count, onUsage: (next) => usage.save(usageKey, next) }),
    };
    cache.set(id, entry);
  }
  const scheduler = entry.scheduler;
  return {
    acquire: async (input, output = 2_000) => {
      const lease = await scheduler.acquire({ input, output });
      return { reconcile: (actualInput, actualOutput) => lease.reconcile(actualInput + actualOutput, actualOutput) };
    },
  };
}

/** Chỉ cho test. */
export function resetSharedLimiters() {
  cache.clear();
}
