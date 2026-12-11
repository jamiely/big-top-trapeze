import { app, BrowserWindow, protocol, screen } from "electron";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { windowLayout } from "./window.mjs";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const distRoot = path.join(projectRoot, "dist");
const origin = "bigtop://app";
const smoke = process.env.BIGTOP_ELECTRON_SMOKE === "1";
// Sound is synthesized with Web Audio; let it start without waiting for a gesture (the game still unlocks on input).
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
const devUrl = process.env.VITE_DEV_SERVER_URL;
const HOLD_EXIT_MS = 2000;
const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};

protocol.registerSchemesAsPrivileged([
  { scheme: "bigtop", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

/** Serves the built game offline from dist/ under bigtop://app. */
function serveAssets() {
  protocol.handle("bigtop", async (request) => {
    const url = new URL(request.url);
    if (url.host !== "app" || request.method !== "GET") {
      return new Response("Forbidden", { status: 403 });
    }
    let relativePath;
    try {
      relativePath = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
    } catch {
      return new Response("Bad path", { status: 400 });
    }
    // Reject Windows drive/UNC syntax as well as traversal on either platform.
    if (relativePath.includes("\\") || relativePath.includes(":")) {
      return new Response("Forbidden", { status: 403 });
    }
    const filename = path.resolve(distRoot, `.${relativePath}`);
    const relative = path.relative(distRoot, filename);
    if (relative.startsWith("..") || path.isAbsolute(relative)) {
      return new Response("Forbidden", { status: 403 });
    }
    try {
      const body = await readFile(filename);
      return new Response(body, {
        headers: { "Content-Type": mimeTypes[path.extname(filename)] ?? "application/octet-stream" },
      });
    } catch (error) {
      return new Response(error.code === "ENOENT" ? "Not found" : "Unable to read asset", {
        status: error.code === "ENOENT" ? 404 : 500,
      });
    }
  });
}

async function createWindow() {
  const layout = windowLayout(screen.getPrimaryDisplay(), process.argv);
  const win = new BrowserWindow({
    title: "Big Top Trapeze",
    ...(smoke ? { width: 630, height: 1008 } : layout.bounds),
    fullscreen: !smoke && layout.fullscreen,
    autoHideMenuBar: true,
    backgroundColor: "#05070d",
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(projectRoot, "electron", "preload.cjs"),
      ...(smoke ? { additionalArguments: ["--bigtop-electron-smoke"] } : {}),
    },
  });
  win.setMenu(null);
  const allowedOrigin = devUrl ? new URL(devUrl).origin : origin;
  const isLocal = (target) => {
    try {
      const url = new URL(target);
      return devUrl ? url.origin === allowedOrigin : url.protocol === "bigtop:" && url.host === "app";
    } catch {
      return false;
    }
  };
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  for (const name of ["will-navigate", "will-redirect", "will-frame-navigate"]) {
    win.webContents.on(name, (event, url) => {
      if (!isLocal(url ?? event.url)) event.preventDefault();
    });
  }
  win.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  win.webContents.session.setPermissionCheckHandler(() => false);
  // Holding C (the credit button) for two seconds quits back to the launcher; a tap still adds a credit.
  let exitTimer = null;
  // A key released while the window is unfocused never reports keyUp; don't let that quit the game.
  win.on("blur", () => { clearTimeout(exitTimer); exitTimer = null; });
  win.webContents.on("before-input-event", (event, input) => {
    if (input.code === "KeyC") {
      if (input.type === "keyUp") { clearTimeout(exitTimer); exitTimer = null; }
      else if (input.type === "keyDown" && !exitTimer) exitTimer = setTimeout(() => win.close(), HOLD_EXIT_MS);
    }
    if (input.type !== "keyDown") return;
    if (input.key === "Escape") {
      event.preventDefault();
      win.close();
    } else if (input.key === "F11") {
      event.preventDefault();
      win.setFullScreen(!win.isFullScreen());
    }
  });
  win.webContents.on("render-process-gone", (_event, details) => {
    console.error(`Renderer exited: ${details.reason}`);
    app.exit(1);
  });
  const smokeRun = smoke ? (await import("./smoke.mjs")).prepareSmoke(win, projectRoot) : null;
  const rendererUrl = new URL(devUrl ?? `${origin}/index.html`);
  if (process.argv.includes('--credits')) rendererUrl.searchParams.set('credits', '1');
  await win.loadURL(rendererUrl.href);
  if (smokeRun) {
    await smokeRun();
  } else {
    if (!layout.fullscreen) win.maximize();
    win.show();
  }
}

app.whenReady().then(async () => {
  serveAssets();
  await createWindow();
}).catch((error) => {
  console.error(error);
  app.exit(1);
});

// This is a game: closing its window must return control to the launcher on every OS.
app.on("window-all-closed", () => app.quit());
