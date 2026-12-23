// the fake bridge: data in memory (env SIM_DB = a JSON file to start from and write to), saved files kept in window.__saved
const fs = require("fs");
const F = process.env.SIM_DB; let db = {}; try { if (F && fs.existsSync(F)) db = JSON.parse(fs.readFileSync(F, "utf8")); } catch (e) {}
const keep = () => { if (F) fs.writeFileSync(F, JSON.stringify(db)); };
window.__saved = []; window.__shared = []; window.__opened = [];
let upd = { status: "idle", running: "1.0.0", progress: 0, lastCheck: "", error: "" };
const setU = (o) => { upd = Object.assign({}, upd, o); if (window.__valkUpd) window.__valkUpd(upd); };
// the app's own store folder (env SIM_STORE) and sockets, as MainActivity.java gives them
const path = require("path"), net = require("net"), STORE = process.env.SIM_STORE || "";
const at = (p) => { const f = path.resolve(STORE, p); if (f !== STORE && !f.startsWith(STORE + path.sep)) throw new Error("outside"); return f; };
const socks = new Map(); let sockSeq = 0;
if (process.env.SIM_MAIL_PLAIN) window.__valkMailPlain = true; // the tests' fake mail servers speak plain TCP
window.__fsOpened = []; window.__fsShared = []; window.__urls = [];
const PINF = STORE ? path.join(STORE, "..", "pin.json") : "";
const pinRead = () => { try { return JSON.parse(fs.readFileSync(PINF, "utf8")); } catch (e) { return {}; } }, pinWrite = (o) => fs.writeFileSync(PINF, JSON.stringify(o));
let simUnlocked = !pinRead().hash, simIncoming = [];
window.__dlDeleted = [];
window.__simShare = (name, b64) => { simIncoming.push({ name, data: b64 }); if (window.__valkIncoming) window.__valkIncoming(); }; // as if another app shared a PDF with Valkyrys
window.ValkAndroid = {
  dbLoad: () => JSON.stringify(db),
  dbPut: (p, j) => { db[p] = JSON.parse(j); keep(); },
  dbDel: (p) => { delete db[p]; keep(); },
  saveFile: (name, b64) => { if (process.env.SIM_OUT) fs.writeFileSync(require("path").join(process.env.SIM_OUT, name), Buffer.from(b64, "base64")); window.__saved.push(name); return "content://sim/" + encodeURIComponent(name); },
  share: (j) => { window.__shared.push(JSON.parse(j)); },
  open: (u, m) => { window.__opened.push([u, m]); },
  fsStat: (p) => { try { const st = fs.statSync(at(p)); return JSON.stringify({ dir: st.isDirectory(), size: st.size, mtime: st.mtimeMs }); } catch (e) { return null; } },
  fsList: (p) => { try { return JSON.stringify(fs.readdirSync(at(p), { withFileTypes: true }).map((e) => { const st = fs.statSync(path.join(at(p), e.name)); return { name: e.name, dir: e.isDirectory(), size: st.size, mtime: st.mtimeMs }; })); } catch (e) { return null; } },
  fsRead: (p) => { try { return fs.readFileSync(at(p)).toString("base64"); } catch (e) { return null; } },
  fsWrite: (p, b64, flag) => { try { fs.mkdirSync(path.dirname(at(p)), { recursive: true }); if (flag === "wx" && fs.existsSync(at(p))) return "EEXIST"; fs.writeFileSync(at(p), Buffer.from(b64, "base64")); return "ok"; } catch (e) { return "ERR"; } },
  fsRename: (a, b) => { try { fs.renameSync(at(a), at(b)); return true; } catch (e) { return false; } },
  fsDelete: (p) => { try { fs.unlinkSync(at(p)); return true; } catch (e) { return false; } },
  fsMkdir: (p) => { try { fs.mkdirSync(at(p), { recursive: true }); return true; } catch (e) { return false; } },
  fsOpen: (p) => { if (!fs.existsSync(at(p))) return false; window.__fsOpened.push(p); return true; },
  fsShare: (j) => { window.__fsShared.push(JSON.parse(j)); },
  openUrl: (u) => { window.__urls.push(u); },
  importDownloads: (dir) => { let n = 0; const src = process.env.SIM_OUT; if (src) for (const f of fs.readdirSync(src)) if (/\.(pdf|docx)$/i.test(f) && !fs.existsSync(path.join(at(dir), f))) { fs.copyFileSync(path.join(src, f), path.join(at(dir), f)); n++; } return n; },
  encrypt: (t) => "sim:" + Buffer.from(t, "utf8").toString("base64"),
  decrypt: (t) => Buffer.from(String(t).replace(/^sim:/, ""), "base64").toString("utf8"),
  sockOpen: (host, port) => {
    const id = ++sockSeq, s = net.connect({ host, port }); socks.set(id, s);
    const ev = (name, data) => { if (window.__valkSock) window.__valkSock(id, name, data); };
    s.on("data", (d) => ev("data", d.toString("base64"))); s.on("error", (e) => ev("error", (e.code || "ECONNRESET") + "|" + e.message)); s.on("close", () => { socks.delete(id); ev("close", ""); });
    return id;
  },
  sockWrite: (id, b64) => { const s = socks.get(id); if (s) s.write(Buffer.from(b64, "base64")); },
  sockClose: (id) => { const s = socks.get(id); if (s) s.destroy(); },
  // PIN (kept in SIM_STORE/../pin.json, plain hash: only the page side is tested here), PDFs from "another app", the Downloads copy
  pinState: () => { const p = pinRead(); return JSON.stringify({ has: !!p.hash, skipped: !!p.skipped, unlocked: simUnlocked, len: p.hash ? p.len : 0, wait: 0 }); },
  pinVerify: (pin) => { const p = pinRead(); const ok = !p.hash || p.hash === "h" + pin; if (ok) simUnlocked = true; return JSON.stringify(ok ? { ok: true } : { ok: false, left: 4, wait: 0 }); },
  pinSetup: (pin) => { if (pinRead().hash) return JSON.stringify({ ok: false, error: "exists" }); pinWrite({ hash: "h" + pin, len: pin.length }); simUnlocked = true; return JSON.stringify({ ok: true }); },
  pinChange: (o, pin) => { if (pinRead().hash !== "h" + o) return JSON.stringify({ ok: false, left: 4, wait: 0 }); pinWrite({ hash: "h" + pin, len: pin.length }); return JSON.stringify({ ok: true }); },
  pinRemove: (o) => { if (pinRead().hash !== "h" + o) return JSON.stringify({ ok: false, left: 4, wait: 0 }); pinWrite({ skipped: true }); return JSON.stringify({ ok: true }); },
  pinSkip: () => { if (!pinRead().hash) pinWrite({ skipped: true }); return JSON.stringify({ ok: true }); },
  incoming: () => { const l = simIncoming; simIncoming = []; return JSON.stringify(l); },
  downloadsDelete: (name) => { window.__dlDeleted.push(name); const f = process.env.SIM_OUT && path.join(process.env.SIM_OUT, name); if (f && fs.existsSync(f)) { fs.unlinkSync(f); return 1; } return 0; },
  // updates: the fake knows of version 9.9.9; downloading takes a moment; "restart" is only noted
  updState: () => JSON.stringify(upd),
  updCheck: () => { setU({ status: "checking" }); setTimeout(() => setU({ status: "available", latest: { version: "9.9.9", size: 2300000, notes: [] }, lastCheck: new Date().toISOString() }), 150); },
  updInstall: () => { setU({ status: "downloading", progress: 0 }); setTimeout(() => setU({ progress: 0.5 }), 150); setTimeout(() => setU({ status: "ready", progress: 1 }), 400); },
  updRestart: () => { window.__restarted = (window.__restarted || 0) + 1; },
};
