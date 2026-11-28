/**
 * Backend chạy ngay trong tiến trình test: gọi thẳng các handler thật của server (jobs, trợ lý AI, kịch bản, Flow)
 * ở chế độ giả (STORYPROMPT_ASSISTANT_MOCK=1, Flow giả, không nghỉ giữa ảnh). fetch tới địa chỉ ngoài bị chặn:
 * test không thể gọi Gemini/TTS/Flow thật.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { vi } from "vitest";
import { handleApi } from "../../src/server/api.js";
import { handleAssistantApi, isAssistantPath } from "../../src/server/assistant/api.js";
import { AssistantRuns, handleAssistantRuns, isAssistantRunPath } from "../../src/server/assistant/runs.js";
import { handleFlowApi, isFlowPath } from "../../src/server/flow/api.js";
import { FlowImageManager } from "../../src/server/flow/imageJobs.js";
import { MockFlowDriver } from "../../src/server/flow/mockDriver.js";
import { resetSharedLimiters } from "../../src/server/geminiLimiter.js";
import { memoryUsage } from "../../src/server/jobLanes.js";
import { JobManager } from "../../src/server/jobs.js";
import { handleJobsApi, isJobsPath } from "../../src/server/jobsApi.js";
import { handleScriptApi, isScriptPath } from "../../src/server/script/api.js";
import { handleProjectsApi, isProjectsPath, ProjectStore } from "../../src/server/projects.js";

export type Route = (request: Request, url: URL) => Promise<Response | undefined> | Response | undefined;

export type Backend = {
  calls: { method: string; path: string; body?: string }[];
  external: string[];
  override: (route: Route) => void;
  share: { url: string | null; status: string };
  flowDriver: MockFlowDriver;
  jobs: JobManager;
  flow: FlowImageManager;
  projects: ProjectStore;
  dispose: () => void;
};

const PUBLIC = join(process.cwd(), "public");

/** allowMock: bật nút Mô phỏng (server đặt STORYPROMPT_ALLOW_MOCK=1). App thật mặc định tắt. */
export function startBackend(options: { allowMock?: boolean } = {}): Backend {
  const dir = mkdtempSync(join(tmpdir(), "sp-ui-"));
  if (options.allowMock === false) delete process.env.STORYPROMPT_ALLOW_MOCK;
  else process.env.STORYPROMPT_ALLOW_MOCK = "1";
  resetSharedLimiters();
  const usage = memoryUsage();
  const env = { STORYPROMPT_ASSISTANT_MOCK: "1" } as NodeJS.ProcessEnv;
  const jobs = new JobManager({ dir: join(dir, "jobs"), usage, env: {} as NodeJS.ProcessEnv, persistDelayMs: 5 });
  const flowDriver = new MockFlowDriver();
  const flow = new FlowImageManager({ dir: join(dir, "flow"), driver: flowDriver, sleep: async () => {} });
  const runs = new AssistantRuns(jobs, flow, { forceMockPrompts: true });
  const projects = new ProjectStore(join(dir, "projects"), { jobsDir: join(dir, "jobs") });
  const overrides: Route[] = [];
  const backend: Backend = {
    calls: [],
    external: [],
    override: (route) => overrides.unshift(route),
    share: { url: null, status: "off" },
    flowDriver,
    jobs,
    flow,
    projects,
    dispose: () => {
      delete process.env.STORYPROMPT_ALLOW_MOCK;
      vi.unstubAllGlobals();
      jobs.flush();
      flow.flush();
      rmSync(dir, { recursive: true, force: true });
    },
  };

  const dispatch = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    for (const route of overrides) {
      const hit = await route(request.clone(), url);
      if (hit) return hit;
    }
    const path = url.pathname;
    if (path === "/api/share") return Response.json(backend.share);
    if (!path.startsWith("/api")) {
      try {
        const body = readFileSync(join(PUBLIC, decodeURIComponent(path)));
        return new Response(body, { status: 200, headers: { "content-type": path.endsWith(".jpg") ? "image/jpeg" : "text/plain; charset=utf-8" } });
      } catch {
        return new Response("not found", { status: 404 });
      }
    }
    if (isAssistantRunPath(path)) return handleAssistantRuns(request, runs);
    if (isFlowPath(path)) return handleFlowApi(request, flow, flowDriver);
    if (isJobsPath(path)) return handleJobsApi(request, jobs);
    if (isProjectsPath(path)) return handleProjectsApi(request, projects);
    if (isAssistantPath(path)) return handleAssistantApi(request, { env, usage });
    if (isScriptPath(path)) return handleScriptApi(request, { env, usage, dataDir: dir });
    return handleApi(request);
  };

  const fakeFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, "http://localhost");
    if (url.host !== "localhost") {
      backend.external.push(url.href);
      throw new Error(`Test chặn mạng ngoài: ${url.host}`);
    }
    let body: BodyInit | undefined;
    const source = init?.body;
    if (source instanceof Blob) body = new Uint8Array(await source.arrayBuffer());
    else if (source !== undefined && source !== null) body = source as BodyInit;
    // AbortSignal của jsdom không dùng được cho Request của Node: tự xử lý huỷ ở phía client.
    const outer = init?.signal ?? undefined;
    const aborted = () => new DOMException("The operation was aborted.", "AbortError");
    if (outer?.aborted) throw aborted();
    const request = new Request(url.href, { method: init?.method ?? "GET", headers: init?.headers, body });
    backend.calls.push({ method: request.method, path: url.pathname + url.search, body: typeof body === "string" ? body : undefined });
    const response = await dispatch(request);
    if (!outer || !response.body) return response;
    if (outer.aborted) throw aborted();
    const reader = response.body.getReader();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        outer.addEventListener("abort", () => {
          controller.error(aborted());
          void reader.cancel().catch(() => undefined);
        });
      },
      async pull(controller) {
        try {
          const { done, value } = await reader.read();
          if (done) controller.close();
          else controller.enqueue(value);
        } catch (error) {
          controller.error(error);
        }
      },
    });
    return new Response(stream, { status: response.status, statusText: response.statusText, headers: response.headers });
  };
  vi.stubGlobal("fetch", vi.fn(fakeFetch));
  return backend;
}
