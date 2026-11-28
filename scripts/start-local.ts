import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, unlinkSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnvFiles } from "../src/server/env.js";
import { readPid, writePid } from "./autostart.js";

/**
 * Chạy server StoryPrompt (47230) + Cloudflare Tunnel.
 * Mặc định còn cổng đăng nhập (47231). Đặt STORYPROMPT_NO_AUTH=1 trong .env để hầm nối thẳng tới 47230, không mật khẩu.
 * An toàn khi chạy trùng: nếu một tiến trình start-local khác còn sống thì thoát.
 * Nếu cổng đã có sẵn (bạn tự chạy npm start / npm run share) thì không mở thêm bản nữa, chỉ trông chừng.
 * Không đụng tới Chrome / job Flow. Không in mật khẩu hay khóa.
 *
 *   npm run start-local
 */
const root = fileURLToPath(new URL("..", import.meta.url));
loadEnvFiles(root);
// Dev (`npm run dev`) dùng PORT trong .env (47222) cho proxy Vite. Server production / start-local luôn dùng 47230 trừ khi đặt STORYPROMPT_PORT.
const serverPort = Number(process.env.STORYPROMPT_PORT) || 47230;
const gatewayPort = Number(process.env.STORYPROMPT_GATEWAY_PORT) || 47231;
const noAuth = /^(1|true|yes)$/i.test((process.env.STORYPROMPT_NO_AUTH ?? "").trim());
const pidPath = join(root, "autostart.pid");
const linkFile = join(root, "public-link.txt");

function log(message: string) {
  console.log(`[start-local] ${message}`);
}

export function portOpen(port: number, host = "127.0.0.1"): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection({ port, host });
    socket.setTimeout(800);
    socket.on("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.on("error", () => resolve(false));
    socket.on("timeout", () => {
      socket.destroy();
      resolve(false);
    });
  });
}

function spawnNode(script: string, extraArgs: string[] = []): ChildProcess {
  const tsx = join(root, "node_modules", "tsx", "dist", "cli.mjs");
  return spawn(process.execPath, [tsx, script, ...extraArgs], {
    cwd: root,
    stdio: "inherit",
    windowsHide: true,
    env: { ...process.env, PORT: String(serverPort) },
  });
}

function cloudflaredPath(): string {
  const candidates = [process.env.CLOUDFLARED_PATH, "C:\\Program Files (x86)\\cloudflared\\cloudflared.exe", "C:\\Program Files\\cloudflared\\cloudflared.exe"].filter(Boolean) as string[];
  return candidates.find((item) => existsSync(item)) ?? "cloudflared";
}

/** Khi STORYPROMPT_NO_AUTH=1: hầm nối thẳng tới server, không mở cổng đăng nhập. */
function spawnTunnel(): ChildProcess {
  writeFileSync(linkFile, "(đang tạo link…)\n");
  const child = spawn(cloudflaredPath(), ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${serverPort}`], {
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
    cwd: root,
  });
  const onData = (chunk: Buffer) => {
    const found = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(chunk.toString("utf8"));
    if (found) {
      writeFileSync(linkFile, `${found[0]}\n`);
      log(`Link công khai (không mật khẩu): ${found[0]}`);
    }
  };
  child.stdout?.on("data", onData);
  child.stderr?.on("data", onData);
  child.on("error", (error) => log(`Không chạy được cloudflared: ${error.message}`));
  return child;
}

const existing = readPid(pidPath);
if (existing && existing !== process.pid) {
  log(`Đã có start-local (pid ${existing}) đang chạy. Không mở thêm bản nữa.`);
  process.exit(0);
}
writePid(pidPath, process.pid);

let server: ChildProcess | undefined;
let share: ChildProcess | undefined;
let stopping = false;
let startingServer = false;
let startingShare = false;

async function ensure() {
  if (stopping) return;
  if (!(await portOpen(serverPort))) {
    if (startingServer || (server && server.exitCode === null)) return;
    startingServer = true;
    log(`Mở server ở cổng ${serverPort}.`);
    server = spawnNode("server.ts", ["--production"]);
    server.on("exit", (code) => {
      startingServer = false;
      if (!stopping) log(`Server dừng (mã ${code}). Sẽ mở lại.`);
    });
    return;
  }
  startingServer = false;
  if (noAuth) {
    if (startingShare || (share && share.exitCode === null)) return;
    startingShare = true;
    log(`Mở đường hầm thẳng tới cổng ${serverPort} (không mật khẩu).`);
    share = spawnTunnel();
    share.on("exit", (code) => {
      startingShare = false;
      if (!stopping) log(`Đường hầm dừng (mã ${code}). Sẽ mở lại, link sẽ ĐỔI.`);
    });
    return;
  }
  if (!(await portOpen(gatewayPort))) {
    if (startingShare || (share && share.exitCode === null)) return;
    startingShare = true;
    log(`Mở cổng đăng nhập và đường hầm (cổng ${gatewayPort}).`);
    share = spawnNode(join("scripts", "share.ts"));
    share.on("exit", (code) => {
      startingShare = false;
      if (!stopping) log(`Cổng đăng nhập dừng (mã ${code}). Sẽ mở lại.`);
    });
  }
}

const timer = setInterval(() => void ensure(), 5000);
void ensure();
log(`Trông chừng server :${serverPort}` + (noAuth ? " (hầm không mật khẩu)." : ` và cổng đăng nhập :${gatewayPort}.`) + " Link hiện tại nằm ở public-link.txt");

function shutdown() {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  server?.kill();
  share?.kill();
  try {
    if (readPid(pidPath) === process.pid && existsSync(pidPath)) unlinkSync(pidPath);
  } catch {
    /* bỏ */
  }
  process.exit(0);
}

for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, shutdown);
