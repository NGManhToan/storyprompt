import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AUTOSTART_NAME, autostartVbs, installAutostart, isAutostartInstalled, readPid, uninstallAutostart, windowsStartupDir, writePid } from "../scripts/autostart.js";

describe("autostart helpers", () => {
  it("tạo và gỡ script trong thư mục Startup (thư mục tạm), không chứa mật khẩu", () => {
    const repo = mkdtempSync(join(tmpdir(), "sp-repo-"));
    const startup = mkdtempSync(join(tmpdir(), "sp-start-"));
    const vbs = autostartVbs(repo);
    expect(vbs).toContain(repo);
    expect(vbs).toContain("start-local.ts");
    expect(vbs).toMatch(/,\s*0,\s*False/); // ẩn cửa sổ
    expect(vbs.toLowerCase()).not.toMatch(/password|gsk_|aiza|cfut_|aq\./);
    const { path } = installAutostart(repo, startup);
    expect(path).toBe(join(startup, AUTOSTART_NAME));
    expect(isAutostartInstalled(startup)).toBe(true);
    expect(readFileSync(path, "utf8")).toBe(vbs);
    expect(installAutostart(repo, startup).path).toBe(path); // chạy lại an toàn
    expect(uninstallAutostart(startup)).toEqual({ removed: true, path });
    expect(existsSync(path)).toBe(false);
    expect(uninstallAutostart(startup).removed).toBe(false);
  });

  it("đọc PID: process còn sống / tệp hỏng / không có tệp", () => {
    const dir = mkdtempSync(join(tmpdir(), "sp-pid-"));
    const path = join(dir, "autostart.pid");
    expect(readPid(path)).toBeNull();
    writeFileSync(path, "not-a-pid\n");
    expect(readPid(path)).toBeNull();
    writePid(path, process.pid);
    expect(readPid(path)).toBe(process.pid);
    writePid(path, 99999999);
    expect(readPid(path)).toBeNull();
  });

  it("ghép đúng thư mục Startup Windows từ APPDATA", () => {
    expect(windowsStartupDir({ APPDATA: "C:\\\\Users\\\\A\\\\AppData\\\\Roaming" })?.replace(/\\/g, "/")).toMatch(/Start Menu\/Programs\/Startup$/);
    expect(windowsStartupDir({})).toBeNull();
  });
});
