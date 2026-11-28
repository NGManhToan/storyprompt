import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadEnvFiles } from "../src/server/env.js";

const KEYS = ["SP_T_A", "SP_T_B", "SP_T_C", "SP_T_D", "SP_T_E", "SP_T_KEEP", "SP_T_EMPTY", "SP_T_LOCAL"];
afterEach(() => { for (const key of KEYS) delete process.env[key]; });

describe("loadEnvFiles", () => {
  it("đọc .env.local trước .env, bỏ chú thích/ngoặc, không ghi đè biến có sẵn, bỏ giá trị rỗng", () => {
    const dir = mkdtempSync(join(tmpdir(), "sp-env-"));
    try {
      writeFileSync(join(dir, ".env.local"), "SP_T_LOCAL=local\nSP_T_A=from-local\n");
      writeFileSync(join(dir, ".env"), [
        "# chú thích", "", "SP_T_A=from-env", 'SP_T_B="quoted # not comment"', "SP_T_C='single'",
        "export SP_T_D=exported   # trailing comment", "SP_T_KEEP=overwritten", "SP_T_EMPTY=", "not a valid line", "SP_T_E = spaced ",
      ].join("\r\n"));
      process.env.SP_T_KEEP = "preset";
      expect(loadEnvFiles(dir)).toEqual([".env.local", ".env"]);
      expect(process.env.SP_T_LOCAL).toBe("local");
      expect(process.env.SP_T_A).toBe("from-local");
      expect(process.env.SP_T_B).toBe("quoted # not comment");
      expect(process.env.SP_T_C).toBe("single");
      expect(process.env.SP_T_D).toBe("exported");
      expect(process.env.SP_T_E).toBe("spaced");
      expect(process.env.SP_T_KEEP).toBe("preset");
      expect(process.env.SP_T_EMPTY).toBeUndefined();
      expect(loadEnvFiles(dir, [".missing"])).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
