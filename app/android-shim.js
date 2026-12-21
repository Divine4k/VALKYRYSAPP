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
    if (pdfs.length) { const s = document.createElement("button"); s.type = "button"; s.id = "andShare"; s.style.cssText = btn + "background:#f5b301;color:#111"; s.textContent = t.share; s.onclick = () => A.share(JSON.stringify(pdfs.map((f) => f.uri))); bar.appendChild(s); }
    if (batch.length === 1) { const o = document.createElement("button"); o.type = "button"; o.id = "andOpen"; o.style.cssText = btn + "background:#2a2a2a;color:#fff"; o.textContent = t.open; o.onclick = () => A.open(batch[0].uri, MIME[batch[0].ext] || "*/*"); bar.appendChild(o); }
    const x = document.createElement("button"); x.type = "button"; x.setAttribute("aria-label", t.close); x.style.cssText = btn + "background:transparent;color:#aaa;padding:8px 10px"; x.textContent = "×"; x.onclick = hideBar; bar.appendChild(x);
    bar.hidden = false; clearTimeout(hideT); hideT = setTimeout(hideBar, 30000);
  }
  function hideBar() { if (bar) bar.hidden = true; batch = []; }
  let lastSave = 0;
  const downloads = {
    async save({ filename, data }) {
      const u8 = data instanceof Uint8Array ? data : new Uint8Array(data instanceof Blob ? await data.arrayBuffer() : data instanceof ArrayBuffer ? data : await new Blob([data]).arrayBuffer());
      const uri = A.saveFile(String(filename), b64(u8));
      if (!uri) throw new Error(T().fail);
      if (Date.now() - lastSave > 8000) batch = []; // files saved in one go belong together
      lastSave = Date.now();
      batch.push({ uri, name: String(filename), ext: String(filename).split(".").pop().toLowerCase() }); showBar();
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

  window.claude = { use: async (name) => { if (name === "db") { await load(); return db; } if (name === "downloads") return downloads; return null; } };
})();
