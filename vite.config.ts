import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    port: 47221,
    strictPort: true,
    allowedHosts: [".cursorvm.com"],
    proxy: {
      "/api": {
        target: "http://127.0.0.1:47222",
        changeOrigin: true,
      },
    },
  },
  preview: {
    host: "0.0.0.0",
    port: 47221,
    strictPort: true,
    allowedHosts: [".cursorvm.com"],
  },
  test: {
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    environment: "node",
    setupFiles: ["tests/ui/setup.ts"],
    testTimeout: 20_000,
    coverage: {
      provider: "v8",
      include: ["src/**"],
      // main.tsx chỉ gắn <App/> vào #root (không có logic) — điểm vào duy nhất bị loại khỏi độ phủ.
      exclude: ["src/main.tsx"],
      reporter: ["text-summary", "json-summary"],
      thresholds: { lines: 80 },
    },
  },
});
