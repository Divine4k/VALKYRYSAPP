// the fake bridge: data in memory (env SIM_DB = a JSON file to start from and write to), saved files kept in window.__saved
const fs = require("fs");
const F = process.env.SIM_DB; let db = {}; try { if (F && fs.existsSync(F)) db = JSON.parse(fs.readFileSync(F, "utf8")); } catch (e) {}
const keep = () => { if (F) fs.writeFileSync(F, JSON.stringify(db)); };
window.__saved = []; window.__shared = []; window.__opened = [];
let upd = { status: "idle", running: "1.0.0", progress: 0, lastCheck: "", error: "" };
const setU = (o) => { upd = Object.assign({}, upd, o); if (window.__valkUpd) window.__valkUpd(upd); };
window.ValkAndroid = {
  dbLoad: () => JSON.stringify(db),
  dbPut: (p, j) => { db[p] = JSON.parse(j); keep(); },
  dbDel: (p) => { delete db[p]; keep(); },
  saveFile: (name, b64) => { if (process.env.SIM_OUT) fs.writeFileSync(require("path").join(process.env.SIM_OUT, name), Buffer.from(b64, "base64")); window.__saved.push(name); return "content://sim/" + encodeURIComponent(name); },
  share: (j) => { window.__shared.push(JSON.parse(j)); },
  open: (u, m) => { window.__opened.push([u, m]); },
  // updates: the fake knows of version 9.9.9; downloading takes a moment; "restart" is only noted
  updState: () => JSON.stringify(upd),
  updCheck: () => { setU({ status: "checking" }); setTimeout(() => setU({ status: "available", latest: { version: "9.9.9", size: 2300000, notes: [] }, lastCheck: new Date().toISOString() }), 150); },
  updInstall: () => { setU({ status: "downloading", progress: 0 }); setTimeout(() => setU({ progress: 0.5 }), 150); setTimeout(() => setU({ status: "ready", progress: 1 }), 400); },
  updRestart: () => { window.__restarted = (window.__restarted || 0) + 1; },
};
