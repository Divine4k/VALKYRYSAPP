// The phone app's web side, in a phone-sized window with a fake bridge (tools/android_sim): first start, an invoice from a PO, saving, the share bar, restart.
//   xvfb-run -a node tools/test_android.js el/linux/electron po/PO-008148.pdf
// The Android part itself (MainActivity.java) cannot be run here.
const { _electron } = require("playwright");
const fs = require("fs"), path = require("path"), http = require("http"), os = require("os");
const [EL, PO] = process.argv.slice(2).map((p) => path.resolve(p));
const WEB = path.join(__dirname, "../android/app/src/main/assets/web"), OUT = fs.mkdtempSync(path.join(os.tmpdir(), "vk-android-"));
const MIME = { html: "text/html", js: "text/javascript", mjs: "text/javascript", css: "text/css", png: "image/png", ttf: "font/ttf", docx: "application/octet-stream" };
let fails = 0, n = 0;
const ok = (c, m, x) => { n++; if (!c) { fails++; console.log("FAIL", m, x === undefined ? "" : JSON.stringify(x)); } };
(async () => {
  const APPD = path.join(path.dirname(EL), "resources/app"); fs.rmSync(APPD, { recursive: true, force: true }); fs.cpSync(path.join(__dirname, "android_sim"), APPD, { recursive: true }); // the simulator is this copy of Electron's app
  const srv = http.createServer((q, r) => {
    const p = path.join(WEB, decodeURIComponent(q.url.split("?")[0] === "/" ? "/index.html" : q.url.split("?")[0]));
    if (!p.startsWith(WEB) || !fs.existsSync(p)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { "content-type": MIME[p.split(".").pop()] || "application/octet-stream" }); r.end(fs.readFileSync(p));
  });
  await new Promise((d) => srv.listen(0, "127.0.0.1", d));
  const env = { ...process.env, SIM_URL: `http://127.0.0.1:${srv.address().port}/index.html`, SIM_DB: path.join(OUT, "data.json"), SIM_OUT: OUT, SIM_STORE: path.join(OUT, "store"), SIM_MAIL_PLAIN: "1" };
  fs.mkdirSync(path.join(OUT, "store"));
  const launch = async () => { const app = await _electron.launch({ executablePath: EL, args: ["--no-sandbox", "--disable-gpu"], env }); const page = await app.firstWindow(); const errs = []; page.on("pageerror", (e) => errs.push(String(e))); return { app, page, errs }; };
  let { app, page, errs } = await launch();
  const shot = (name) => page.screenshot({ path: path.join(OUT, name + ".png") });
  await page.waitForSelector(".lk-langs");
  globalThis.__ctx = { app, page, errs, shot, OUT, ok, launch, PO };
  await require("./test_android_steps.js")(globalThis.__ctx);
  console.log(fails ? `FAILED ${fails} of ${n}` : `ok ${n} checks`, "files:", OUT);
  srv.close(); process.exit(fails ? 5 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
