import type { FlowDriver, FlowStatus, GenerateRequest, GeneratedImage } from "./driver.js";

/** Ảnh PNG 1×1 dùng cho Flow giả. */
const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4f70000000049454e44ae426082",
  "hex",
);
const PROJECT = "https://flow.google.com/project/00000000-0000-0000-0000-000000000000";

/**
 * Flow giả (STORYPROMPT_FLOW_MOCK=1): không mở Chrome, không đăng nhập, không gửi gì lên Google.
 * Dùng để test nút Tạo ảnh / trợ lý AI mà không tốn lượt ảnh thật.
 */
export class MockFlowDriver implements FlowDriver {
  readonly calls: GenerateRequest[] = [];
  async status(): Promise<FlowStatus> {
    return { browserOpen: true, signedIn: true, url: PROJECT, inProject: true, window: "headless" };
  }
  async open() {}
  async currentProjectUrl() {
    return PROJECT;
  }
  async prepare(url?: string) {
    return url || PROJECT;
  }
  async checkReferences(_url: string, names: string[]) {
    return Object.fromEntries(names.map((name) => [name, true]));
  }
  async uploadReference() {}
  async generate(request: GenerateRequest): Promise<GeneratedImage[]> {
    this.calls.push(request);
    return [{ data: PNG, mime: "image/png", width: 1, height: 1, source: "mock" }];
  }
}
