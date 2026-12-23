/* Phone (Android) stand-ins for what the Claude page provides: saved data (db), saving files, and the PDF reader.
   "ValkAndroid" is the bridge of the phone app (android/.../MainActivity.java): data.json in the app's own folder, files into Downloads/Valkyrys. */
(function () {
  "use strict";
  const A = window.ValkAndroid;
  document.documentElement.classList.add("android");

  // --- PDF reader: pdf.js is an ES module, expose the old global API on top of it
  window.pdfjsLib = {
    GlobalWorkerOptions: {},
    getDocument(src) {
      const p = import("/vendor/pdf.min.mjs").then((m) => { m.GlobalWorkerOptions.workerSrc = "/vendor/pdf.worker.min.mjs"; return m.getDocument(src).promise; });
      return { promise: p };
    },
  };

  // --- saved data: kept by the phone app, read once at the start
  let cache = null; const listeners = [];
  const load = async () => { if (!cache) { try { cache = JSON.parse(A.dbLoad()) || {}; } catch (e) { cache = {}; } } return cache; };
  const parse = (v) => (typeof v === "string" ? JSON.parse(v) : v);
  const snapDoc = (path) => ({ id: path.split("/").pop(), exists: path in cache, data: () => structuredClone(parse(cache[path])) });
  const notify = () => listeners.forEach((l) => l());
  const db = {
    doc(path) {
      return {
        async set(obj) { cache[path] = structuredClone(obj); notify(); A.dbPut(path, JSON.stringify(obj)); },
        async delete() { delete cache[path]; notify(); A.dbDel(path); },
        async get() { return snapDoc(path); },
        onSnapshot(cb) { const f = () => cb(snapDoc(path)); listeners.push(f); setTimeout(f, 0); return () => listeners.splice(listeners.indexOf(f), 1); },
      };
    },
    collection(name) {
      const list = () => Object.keys(cache).filter((k) => k.startsWith(name + "/") && !k.slice(name.length + 1).includes("/")).map(snapDoc);
      return { onSnapshot(cb) { const f = () => cb({ docs: list() }); listeners.push(f); setTimeout(f, 0); return () => listeners.splice(listeners.indexOf(f), 1); } };
    },
  };

  // --- saving files: into Downloads/Valkyrys; a bar then offers to open or share what was saved
  const TXT = {
    nl: { saved1: "Bewaard in Downloads/Valkyrys", savedN: "{0} bestanden bewaard in Downloads/Valkyrys", share: "PDF delen", open: "Openen", fail: "Bewaren is niet gelukt.", close: "Sluiten" },
    en: { saved1: "Saved in Downloads/Valkyrys", savedN: "{0} files saved in Downloads/Valkyrys", share: "Share PDF", open: "Open", fail: "Saving failed.", close: "Close" },
    pl: { saved1: "Zapisano w Pobrane/Valkyrys", savedN: "Zapisano {0} pliki w Pobrane/Valkyrys", share: "Udostępnij PDF", open: "Otwórz", fail: "Nie udało się zapisać.", close: "Zamknij" },
  };
  const T = () => TXT[document.documentElement.lang] || TXT.nl;
  const MIME = { pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", csv: "text/csv", zip: "application/zip" };
  const b64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  let batch = [], bar = null, hideT = 0;
  function showBar() {
    if (!bar) {
      bar = document.createElement("div"); bar.id = "andBar";
      bar.style.cssText = "position:fixed;left:8px;right:8px;bottom:calc(72px + env(safe-area-inset-bottom,0px));z-index:9999;background:#111;color:#fff;border:1px solid #333;border-radius:12px;padding:10px 12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;font:14px/1.3 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.35)";
      document.body.appendChild(bar);
    }
    const t = T(), pdfs = batch.filter((f) => f.ext === "pdf"), btn = "font:inherit;font-weight:600;border-radius:8px;padding:8px 12px;border:0;min-height:40px;";
    bar.innerHTML = "";
    const msg = document.createElement("span"); msg.style.cssText = "flex:1 1 160px;min-width:0"; msg.textContent = batch.length === 1 ? t.saved1 : t.savedN.replace("{0}", batch.length); bar.appendChild(msg);
    if (pdfs.length) { const s = document.createElement("button"); s.type = "button"; s.id = "andShare"; s.style.cssText = btn + "background:#f5b301;color:#111"; s.textContent = t.share; s.onclick = () => (pdfs.every((f) => f.path) ? A.fsShare(JSON.stringify(pdfs.map((f) => f.path))) : A.share(JSON.stringify(pdfs.map((f) => f.uri)))); bar.appendChild(s); }
    if (batch.length === 1) { const o = document.createElement("button"); o.type = "button"; o.id = "andOpen"; o.style.cssText = btn + "background:#2a2a2a;color:#fff"; o.textContent = t.open; o.onclick = () => (batch[0].path ? A.fsOpen(batch[0].path) : A.open(batch[0].uri, MIME[batch[0].ext] || "*/*")); bar.appendChild(o); }
    const x = document.createElement("button"); x.type = "button"; x.setAttribute("aria-label", t.close); x.style.cssText = btn + "background:transparent;color:#aaa;padding:8px 10px"; x.textContent = "×"; x.onclick = hideBar; bar.appendChild(x);
    bar.hidden = false; clearTimeout(hideT); hideT = setTimeout(hideBar, 30000);
  }
  function hideBar() { if (bar) bar.hidden = true; batch = []; }
  let lastSave = 0;
  function noteSaved(f) {
    if (Date.now() - lastSave > 8000) batch = []; // files saved in one go belong together
    lastSave = Date.now(); f.ext = f.name.split(".").pop().toLowerCase(); batch.push(f); showBar();
  }
  const downloads = {
    async save({ filename, data }) {
      const u8 = data instanceof Uint8Array ? data : new Uint8Array(data instanceof Blob ? await data.arrayBuffer() : data instanceof ArrayBuffer ? data : await new Blob([data]).arrayBuffer());
      const uri = A.saveFile(String(filename), b64(u8));
      if (!uri) throw new Error(T().fail);
      noteSaved({ uri, name: String(filename) });
      return { status: "saved" };
    },
  };

  // --- the phone's Back button: close the open dialog, else leave Settings; false = nothing to go back from
  window.ValkBack = () => {
    const open = [...document.querySelectorAll("dialog[open]")].pop();
    if (open) { const c = open.querySelector("[data-close],.dlg-close,button[value=cancel]"); if (c) c.click(); else open.close(); return true; }
    return false;
  };

  // --- updates: the same bridge the desktop app gives the page (js/news.js), here a newer APK. "install" downloads it, "restart" hands it to
  //     Android's installer (Android asks once more and the app closes while it is replaced).
  if (A.updState) {
    const subs = [], waits = [];
    const cur = () => { try { return JSON.parse(A.updState()); } catch (e) { return { status: "idle" }; } };
    window.__valkUpd = (st) => {
      subs.forEach((f) => { try { f(st); } catch (e) {} });
      for (let i = waits.length - 1; i >= 0; i--) if (!waits[i].busy.includes(st.status)) waits.splice(i, 1)[0].done(st);
    };
    const until = (busy, start) => new Promise((done) => { waits.push({ busy, done }); start(); setTimeout(() => { const st = cur(); if (!busy.includes(st.status)) window.__valkUpd(st); }, 300); });
    window.valkyrysUpdate = {
      state: async () => cur(),
      check: () => until(["checking"], () => A.updCheck()),
      install: () => until(["downloading"], () => A.updInstall()),
      restart: () => A.updRestart(),
      onState: (cb) => { subs.push(cb); return () => subs.splice(subs.indexOf(cb), 1); },
    };
  }

  // --- the desktop bridge "window.valkyrys" (electron-app/preload.js) on the phone, so folders, Documents, new POs and mail work as on the PC.
  //     The two folders are fixed folders inside the app (nothing to choose): Facturen and Inkooporders. Every invoice saved there also gets a
  //     copy in the phone's Downloads/Valkyrys, where other apps can see it.
  if (A.fsList && window.ValkNode) {
    const N = window.ValkNode, FS = N.require("fs"), { Buffer } = N.require("buffer");
    const DIRS = { invoices: "Facturen", pos: "Inkooporders" }, dirOf = (k) => DIRS[k] || DIRS.invoices, LABEL = { nl: "In de app", en: "In the app", pl: "W aplikacji" };
    const info = (k) => ({ path: (LABEL[document.documentElement.lang] || LABEL.nl) + " › " + dirOf(k), exists: true });
    const EXT = /\.(pdf|docx|doc)$/i, SAVE = /\.(pdf|docx)$/i, okRel = (r) => typeof r === "string" && r && !/(^|\/)\.\.(\/|$)|\\|^\//.test(r);
    const okName = (n) => typeof n === "string" && n.length > 0 && n.length < 240 && !/[\\/:*?"<>|\u0000-\u001f]/.test(n) && n !== "." && n !== "..";
    for (const d of Object.values(DIRS)) FS.mkdirSync(d);
    const cfgRead = () => { try { return JSON.parse(FS.readFileSync("config.json", "utf8")) || {}; } catch (e) { return {}; } };
    const cfgSet = (o) => { try { FS.writeFileSync("config.json", JSON.stringify(Object.assign(cfgRead(), o))); } catch (e) {} };
    // invoices made before the app had its own folders (saved only into Downloads/Valkyrys) are copied in once, so they stay in Documents
    if (!cfgRead().imported) { try { A.importDownloads(DIRS.invoices); } catch (e) {} cfgSet({ imported: true }); }
    // what was deleted in the app is kept 30 days in a hidden folder, then removed for good
    try { for (const e of FS.readdirSync(".trash")) { const t = parseInt(e.name, 10); if (t && Date.now() - t > 30 * 86400000) FS.unlinkSync(".trash/" + e.name); } } catch (e) {}
    const list = (kind) => {
      const root = dirOf(kind), out = [];
      const walk = (dir, rel, depth) => {
        let es; try { es = FS.readdirSync(dir); } catch (e) { return; }
        for (const e of es) {
          if (out.length > 5000 || e.name.startsWith(".") || e.name.startsWith("~$")) continue;
          if (e.isDirectory()) { if (depth < 2) walk(dir + "/" + e.name, rel + e.name + "/", depth + 1); continue; }
          if (EXT.test(e.name)) out.push({ rel: rel + e.name, name: e.name, ext: e.name.split(".").pop().toLowerCase(), mtime: e.mtime, size: e.size });
        }
      };
      walk(root, "", 0); return out;
    };
    const unique = (dir, name) => { const i = name.lastIndexOf("."), base = name.slice(0, i), ext = name.slice(i); let n = name; for (let k = 2; FS.existsSync(dir + "/" + n) && k < 500; k++) n = `${base} (${k})${ext}`; return n; };
    const LINKS = { gTwoSv: "https://myaccount.google.com/signinoptions/twosv", gAppPw: "https://myaccount.google.com/apppasswords", wpMail: "https://poczta.wp.pl/", wpKonto: "https://konto.wp.pl/", onetMail: "https://poczta.onet.pl/", onetAppPw: "https://pomoc.poczta.onet.pl/hasla-do-aplikacji/5m492k4" };
    const pickFile = (accept) => new Promise((done) => { // the phone's file picker
      const i = document.createElement("input"); i.type = "file"; i.accept = accept; i.style.display = "none"; document.body.appendChild(i);
      let fin = false; const end = (f) => { if (fin) return; fin = true; i.remove(); done(f || null); };
      i.addEventListener("change", () => end(i.files && i.files[0])); i.addEventListener("cancel", () => end(null));
      window.addEventListener("focus", () => setTimeout(() => end(i.files && i.files[0]), 1500), { once: true });
      i.click();
    });
    let mail = null; // set below
    window.valkyrys = {
      getFolder: async (kind) => info(kind),
      pickFolder: async (title, kind) => ({ canceled: false, folder: info(kind) }),
      clearFolder: async () => true,
      openFolder: async () => false,
      listFiles: async (kind) => list(kind),
      readFile: async (rel, kind) => { if (!okRel(rel) || !EXT.test(rel)) return null; try { return new Uint8Array(FS.readFileSync(dirOf(kind) + "/" + rel)); } catch (e) { return null; } },
      openFile: async (rel, kind) => (okRel(rel) && EXT.test(rel) && A.fsOpen(dirOf(kind) + "/" + rel) ? { ok: true } : { error: "missing" }),
      revealFile: async (rel, kind) => { if (!okRel(rel) || !FS.existsSync(dirOf(kind) + "/" + rel)) return { error: "missing" }; A.fsShare(JSON.stringify([dirOf(kind) + "/" + rel])); return { ok: true }; }, // no folders to show on a phone: the share sheet instead
      trashFile: async (rel, kind) => { // kept in a hidden folder of the app, never deleted for good
        if (!okRel(rel) || !EXT.test(rel)) return { error: "path" };
        const from = dirOf(kind) + "/" + rel; if (!FS.existsSync(from)) return { error: "missing" };
        const name = rel.split("/").pop();
        try { FS.mkdirSync(".trash"); FS.renameSync(from, ".trash/" + Date.now() + " " + name); }
        catch (e) { try { FS.unlinkSync(from); } catch (e2) { return { error: "trash" }; } } // it must be gone from the folder either way
        if (kind !== "pos") { try { A.downloadsDelete(name); } catch (e) {} } // and the copy in Downloads/Valkyrys
        if (kind === "pos" && mail) { try { mail.forget(rel); } catch (e) {} }
        return { ok: true };
      },
      saveFile: async (name, bytes, overwrite) => {
        if (!okName(name) || !SAVE.test(name)) return { ok: false, error: "name" };
        const buf = Buffer.from(bytes); if (!buf.length || buf.length > 50 * 1024 * 1024) return { ok: false, error: "size" };
        const dir = DIRS.invoices, n = overwrite ? name : unique(dir, name);
        try { FS.writeFileSync(dir + "/" + n, buf); } catch (e) { return { ok: false, error: "write" }; }
        try { A.saveFile(n, buf.toString("base64")); } catch (e) {} // the copy in Downloads/Valkyrys
        noteSaved({ path: dir + "/" + n, name: n });
        return { ok: true, name: n };
      },
      openLink: async (key) => (LINKS[key] ? (A.openUrl(LINKS[key]), true) : false),
      getWelcomed: async () => true, // nothing to ask: the folders are there
      setWelcomed: async () => true,
      // "Save as…": into the phone's Downloads/Valkyrys
      pickAnyDir: async () => ({ canceled: false, dir: "Downloads/Valkyrys" }),
      saveToDir: async (dir, name, bytes) => { if (!okName(name) || !SAVE.test(name)) return { ok: false, error: "name" }; const uri = A.saveFile(name, Buffer.from(bytes).toString("base64")); if (!uri) return { ok: false, error: "write" }; noteSaved({ uri, name }); return { ok: true, name }; },
      saveAsZip: async (defaultName) => ({ canceled: false, path: okName(defaultName) && /\.zip$/i.test(defaultName) ? defaultName : "facturen.zip" }),
      writePicked: async (p, bytes) => { const uri = okName(p) && /\.zip$/i.test(p) ? A.saveFile(p, Buffer.from(bytes).toString("base64")) : ""; if (!uri) return { ok: false, error: "write" }; noteSaved({ uri, name: p }); return { ok: true, path: p, name: p }; },
      // own invoice designs (Word files), kept in the app's templates folder
      importTemplate: async () => {
        const f = await pickFile(".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"); if (!f) return { canceled: true };
        if (f.size > 30 * 1024 * 1024) return { canceled: false, error: "size" };
        let buf; try { buf = Buffer.from(await f.arrayBuffer()); } catch (e) { return { canceled: false, error: "read" }; }
        if (!/\.docx$/i.test(f.name) || buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b) return { canceled: false, error: "format" };
        const id = "c" + Date.now().toString(36) + N.require("crypto").randomBytes(3).toString("hex"), file = id + ".docx";
        try { FS.mkdirSync("templates"); FS.writeFileSync("templates/" + file, buf); } catch (e) { return { canceled: false, error: "write" }; }
        return { canceled: false, id, file, name: f.name.replace(/\.docx$/i, ""), bytes: new Uint8Array(buf) };
      },
      readTemplate: async (file) => { if (!/^c[a-z0-9]{4,40}\.docx$/.test(String(file))) return null; try { return new Uint8Array(FS.readFileSync("templates/" + file)); } catch (e) { return null; } },
      removeTemplate: async (file) => { if (/^c[a-z0-9]{4,40}\.docx$/.test(String(file))) { try { FS.unlinkSync("templates/" + file); } catch (e) {} } return true; },
    };

    // --- e-mail connections "window.valkyrysMail": the desktop app's own mail code (mailfetch.js), with the phone's files and sockets.
    //     Passwords are kept encrypted by the phone (Android Keystore). Mail is checked while the app is open.
    try {
      const subs = [];
      mail = N.require("mailfetch").create({ dataDir: "", poFolder: () => DIRS.pos, encrypt: (t) => A.encrypt(String(t)), decrypt: (t) => A.decrypt(String(t)),
        canRun: () => document.visibilityState === "visible", plain: !!window.__valkMailPlain,
        send: (st) => subs.forEach((f) => { try { f(st); } catch (e) {} }) });
      const u8 = (r) => (r && r.data ? Object.assign({}, r, { data: new Uint8Array(r.data) }) : r);
      window.valkyrysMail = {
        state: async () => mail.state(),
        add: (o) => mail.add({ provider: String((o && o.provider) || ""), user: String((o && o.user) || ""), pass: String((o && o.pass) || ""), host: String((o && o.host) || "") }),
        remove: async (id) => mail.remove(String(id)),
        setEnabled: async (id, on) => mail.setEnabled(String(id), !!on),
        check: (id) => mail.check(id ? String(id) : undefined),
        setMode: async (m) => mail.setMode(m === "ask" ? "ask" : "auto"),
        download: (keys) => mail.download(Array.isArray(keys) ? keys.map(String) : null),
        peek: (key) => mail.peek(String(key)).then(u8),
        fetchPos: (l) => mail.fetchPos(Array.isArray(l) ? l.map(String).slice(0, 200) : []),
        ignore: async (keys) => mail.ignore(Array.isArray(keys) ? keys.map(String) : null),
        seen: async () => mail.seen(),
        notify: async () => false,
        send: (o) => mail.send({ account: String((o && o.account) || ""), to: Array.isArray(o && o.to) ? o.to.map(String).slice(0, 20) : [], subject: String((o && o.subject) || "").slice(0, 300), text: String((o && o.text) || "").slice(0, 20000),
          fromName: String((o && o.fromName) || "").slice(0, 200), attachments: Array.isArray(o && o.attachments) ? o.attachments.slice(0, 40).map((a) => ({ name: String((a && a.name) || ""), bytes: a && a.bytes })) : [] }),
        onChange: (cb) => { if (typeof cb !== "function") return () => {}; subs.push(cb); return () => subs.splice(subs.indexOf(cb), 1); },
      };
      window.addEventListener("load", () => { mail.auto(1500); });
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") mail.check().catch(() => {}); }); // back in the app: look at once
    } catch (e) { console.error("mail", e); }

    // a purchase order picked from the phone's files is also kept in the app's PO folder, as it would be on the PC (statistics and Documents read it there)
    document.addEventListener("change", (e) => {
      const i = e.target; if (!i || i.id !== "file" || !i.files) return;
      for (const f of [...i.files]) {
        const n = String(f.name || "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_");
        if (!/\.pdf$/i.test(n) || !/PO[-_ ]?\d{3,}|inkooporder/i.test(n) || f.size > 40 * 1024 * 1024) continue;
        f.arrayBuffer().then((ab) => { try { FS.writeFileSync(DIRS.pos + "/" + n, Buffer.from(ab), { flag: "wx" }); } catch (err) {} if (typeof window.refreshPoFolder === "function") window.refreshPoFolder().catch(() => {}); }).catch(() => {});
      }
    }, true);

    // PDFs another app handed to Valkyrys ("Share" / "Open with"): given to the page as if picked with "Kies PDF-bestanden"
    let pageUp = false, retry = 0; const queue = [];
    const takeIncoming = () => {
      if (!pageUp || !A.incoming) return;
      try { for (const f of JSON.parse(A.incoming()) || []) queue.push(f); } catch (e) {}
      const input = document.querySelector("#file"); if (!queue.length || !input) return;
      if (document.querySelector("dialog[open]")) { clearTimeout(retry); retry = setTimeout(takeIncoming, 2000); return; } // something is being asked: right after it
      const dt = new DataTransfer();
      for (const f of queue.splice(0)) { try { dt.items.add(new File([Buffer.from(f.data, "base64")], String(f.name || "document.pdf"), { type: "application/pdf" })); } catch (e) {} }
      if (!dt.files.length) return;
      const tab = document.querySelector("#tabInv"); if (tab) tab.click();
      input.files = dt.files; input.dispatchEvent(new Event("change", { bubbles: true }));
    };
    window.__valkIncoming = takeIncoming;
    window.addEventListener("load", () => { Promise.resolve(window.__valkUnlock).then(() => setTimeout(() => { pageUp = true; takeIncoming(); }, 1200)); });

    // what makes no sense on a phone: choosing, opening and forgetting the folders
    const st = document.createElement("style");
    st.textContent = "html.android #folderPick, html.android #folderOpen, html.android #folderClear, html.android #poFolderPick, html.android #poFolderOpen, html.android #poFolderClear, html.android #npPick { display: none !important; }";
    document.head.appendChild(st);
  }

  window.claude = { use: async (name) => { if (name === "db") { await load(); return db; } if (name === "downloads") return downloads; return null; } };
})();
