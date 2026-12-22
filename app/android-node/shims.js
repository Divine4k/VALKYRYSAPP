// Stand-ins for the few Node modules electron-app/mailfetch.js needs, so the SAME mail code runs inside the phone app's page.
// They sit on the phone bridge "ValkAndroid" (MainActivity.java): files in the app's own store folder, and TCP/TLS sockets.
// Put together by tools/build_android_web.py into vendor/android-node.js: def(name, factory) / require(name) come from its wrapper.
/* global def, require */
def("path", (module) => {
  const clean = (p) => String(p).replace(/\\/g, "/").replace(/\/{2,}/g, "/").replace(/^\.\//, "").replace(/(.)\/$/, "$1");
  module.exports = {
    sep: "/",
    join: (...a) => clean(a.filter((x) => x !== "" && x != null).join("/")),
    basename: (p) => clean(p).split("/").pop(),
    dirname: (p) => { const s = clean(p).split("/"); s.pop(); return s.join("/"); },
    extname: (p) => { const b = clean(p).split("/").pop(), i = b.lastIndexOf("."); return i > 0 ? b.slice(i) : ""; },
  };
});

def("fs", (module) => {
  const A = window.ValkAndroid, { Buffer } = require("buffer");
  const norm = (p) => String(p).replace(/\\/g, "/").replace(/^(\.?\/)+/, "");
  const err = (code, p) => Object.assign(new Error(code + ": " + p), { code });
  const stat = (p) => { const s = A.fsStat(norm(p)); return s ? JSON.parse(s) : null; };
  module.exports = {
    existsSync: (p) => !!stat(p),
    statSync: (p) => { const s = stat(p); if (!s) throw err("ENOENT", p); return { size: s.size, mtimeMs: s.mtime, isDirectory: () => !!s.dir, isFile: () => !s.dir }; },
    readFileSync: (p, enc) => { const b = A.fsRead(norm(p)); if (b === null || b === undefined) throw err("ENOENT", p); const buf = Buffer.from(b, "base64"); return enc ? buf.toString(typeof enc === "string" ? enc : enc.encoding || "utf8") : buf; },
    writeFileSync: (p, data, opts) => {
      const buf = Buffer.isBuffer(data) ? data : typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data);
      const r = A.fsWrite(norm(p), buf.toString("base64"), (opts && opts.flag) || "w");
      if (r !== "ok") throw err(r === "EEXIST" ? "EEXIST" : "EIO", p);
    },
    renameSync: (a, b) => { if (!A.fsRename(norm(a), norm(b))) throw err("EIO", a); },
    unlinkSync: (p) => { if (!A.fsDelete(norm(p))) throw err("ENOENT", p); },
    mkdirSync: (p) => { if (norm(p)) A.fsMkdir(norm(p)); },
    readdirSync: (p) => { const l = A.fsList(norm(p)); if (l === null || l === undefined) throw err("ENOENT", p); return JSON.parse(l).map((e) => ({ name: e.name, size: e.size, mtime: e.mtime, isDirectory: () => !!e.dir, isFile: () => !e.dir })); },
  };
});

// sockets: the phone opens them; what comes in is pushed to window.__valkSock(id, "data" | "error" | "close", text)
def("net", (module) => {
  const A = window.ValkAndroid, { Buffer } = require("buffer"), socks = new Map();
  window.__valkSock = (id, ev, data) => { const s = socks.get(id); if (s) s._in(ev, data); };
  class Sock {
    constructor(host, port, secure) { this.h = {}; this.ms = 0; this.tt = 0; this.id = A.sockOpen(String(host), Number(port) | 0, !!secure); socks.set(this.id, this); }
    on(ev, fn) { (this.h[ev] = this.h[ev] || []).push(fn); return this; }
    emit(ev, x) { for (const f of (this.h[ev] || []).slice()) { try { f(x); } catch (e) { console.error(e); } } }
    _touch() { if (!this.ms) return; window.clearTimeout(this.tt); this.tt = window.setTimeout(() => { if (this.tcb) this.tcb(); }, this.ms); }
    _in(ev, data) {
      if (ev === "data") { this._touch(); this.emit("data", Buffer.from(data, "base64")); }
      else if (ev === "error") { const i = String(data).indexOf("|"); this.emit("error", Object.assign(new Error(String(data).slice(i + 1) || "socket error"), { code: String(data).slice(0, i) || "ECONNRESET" })); }
      else if (ev === "close") { socks.delete(this.id); window.clearTimeout(this.tt); this.ms = 0; this.emit("close"); }
    }
    write(d, enc) { this._touch(); const b = Buffer.isBuffer(d) ? d : Buffer.from(String(d), enc || "utf8"); A.sockWrite(this.id, b.toString("base64")); return true; }
    end() {} // the server closes after LOGOUT / QUIT; destroy() follows anyway
    destroy() { window.clearTimeout(this.tt); this.ms = 0; A.sockClose(this.id); }
    setTimeout(ms, cb) { this.ms = ms; this.tcb = cb; this._touch(); }
  }
  module.exports = { Sock, isIP: (h) => (/^\d{1,3}(\.\d{1,3}){3}$/.test(String(h)) ? 4 : String(h).includes(":") ? 6 : 0), connect: (o) => new Sock(o.host, o.port, false) };
});
def("tls", (module) => { const { Sock } = require("net"); module.exports = { connect: (o) => new Sock(o.host, o.port, true) }; });

def("crypto", (module) => {
  const { Buffer } = require("buffer");
  module.exports = { randomBytes: (n) => { const u = new Uint8Array(n); window.crypto.getRandomValues(u); return Buffer.from(u); } };
});
