import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Tên tệp lối tắt / script trong thư mục Startup của Windows (không cần quyền admin). */
export const AUTOSTART_NAME = "StoryPrompt-autostart.vbs";

export function windowsStartupDir(env: NodeJS.Dict<string | undefined> = process.env): string | null {
  const appdata = env.APPDATA;
  if (!appdata) return null;
  return join(appdata, "Microsoft", "Windows", "Start Menu", "Programs", "Startup");
}

/** Script VBS: chạy start-local ẩn cửa sổ, ghi log, không in mật khẩu. */
export function autostartVbs(repoRoot: string): string {
  const root = repoRoot.replace(/"/g, '""');
  const node = process.execPath.replace(/"/g, '""');
  const tsx = join(repoRoot, "node_modules", "tsx", "dist", "cli.mjs").replace(/"/g, '""');
  const script = join(repoRoot, "scripts", "start-local.ts").replace(/"/g, '""');
  const log = join(repoRoot, "autostart.log").replace(/"/g, '""');
  return `Set sh = CreateObject("Wscript.Shell")
sh.CurrentDirectory = "${root}"
sh.Run """${node}"" ""${tsx}"" ""${script}"" >> ""${log}"" 2>&1", 0, False
`;
}

export function installAutostart(repoRoot: string, startupDir: string): { path: string } {
  if (!existsSync(startupDir)) mkdirSync(startupDir, { recursive: true });
  const path = join(startupDir, AUTOSTART_NAME);
  writeFileSync(path, autostartVbs(repoRoot), "utf8");
  return { path };
}

export function uninstallAutostart(startupDir: string): { removed: boolean; path: string } {
  const path = join(startupDir, AUTOSTART_NAME);
  if (!existsSync(path)) return { removed: false, path };
  unlinkSync(path);
  return { removed: true, path };
}

export function isAutostartInstalled(startupDir: string): boolean {
  return existsSync(join(startupDir, AUTOSTART_NAME));
}

const PID_RE = /^\d{1,10}$/;

export function readPid(path: string): number | null {
  if (!existsSync(path)) return null;
  try {
    const text = readFileSync(path, "utf8").trim();
    if (!PID_RE.test(text)) return null;
    const pid = Number(text);
    try {
      process.kill(pid, 0);
      return pid;
    } catch {
      return null;
    }
  } catch {
    return null;
  }
}

export function writePid(path: string, pid: number) {
  writeFileSync(path, `${pid}\n`, "utf8");
}
