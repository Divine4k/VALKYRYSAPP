// the fake bridge: data in memory (env SIM_DB = a JSON file to start from and write to), saved files kept in window.__saved
const fs = require("fs");
const F = process.env.SIM_DB; let db = {}; try { if (F && fs.existsSync(F)) db = JSON.parse(fs.readFileSync(F, "utf8")); } catch (e) {}
const keep = () => { if (F) fs.writeFileSync(F, JSON.stringify(db)); };
window.__saved = []; window.__shared = []; window.__opened = [];
window.ValkAndroid = {
  dbLoad: () => JSON.stringify(db),
  dbPut: (p, j) => { db[p] = JSON.parse(j); keep(); },
  dbDel: (p) => { delete db[p]; keep(); },
  saveFile: (name, b64) => { if (process.env.SIM_OUT) fs.writeFileSync(require("path").join(process.env.SIM_OUT, name), Buffer.from(b64, "base64")); window.__saved.push(name); return "content://sim/" + encodeURIComponent(name); },
  share: (j) => { window.__shared.push(JSON.parse(j)); },
  open: (u, m) => { window.__opened.push([u, m]); },
};
