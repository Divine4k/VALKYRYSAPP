// the steps of tools/test_android.js
module.exports = async (c) => {
  let { page, errs } = c; const { ok, PO, OUT } = c, fs = require("fs"), path = require("path");
  const wait = async (f, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms;) { if (await f()) return true; await page.waitForTimeout(200); } return false; };
  // first start: language, design, own details with the first invoice number
  await page.click(".lk-langs [data-lang=nl]");
  // the PIN question, with the phone's number pad
  await page.click("#lkAskYes");
  ok(await page.evaluate(() => document.querySelectorAll("#lockScreen .lk-pad button[data-d]").length === 10 && document.querySelector("#lkIn").getAttribute("inputmode") === "none"), "the lock screen has a number pad on the phone (the phone's keyboard stays away)");
  const tap = async (digits) => { for (const d of digits) await page.click(`#lockScreen .lk-pad button[data-d="${d}"]`); };
  await tap("1234"); await page.click('#lockScreen .lk-pad button[data-act="go"]'); await tap("1234");
  ok(await wait(() => page.evaluate(() => !document.querySelector("#lockScreen")), 5000), "a PIN is chosen with the pad");
  await page.waitForSelector("#tplDlg[open]");
  ok(await page.evaluate(() => document.documentElement.classList.contains("android")), "the page knows it runs in the phone app");
  await page.click('#tplGrid [data-tpl="valkyrys"]'); await page.click("#tplNext");
  await page.fill("#wzstart", "70"); await page.click("#tplDone"); await page.waitForFunction(() => !document.querySelector("#tplDlg").open);
  await page.click("#newsBtn"); await page.waitForSelector("dialog[open]");
  ok(await page.evaluate(() => window.ValkBack()) === true && await wait(() => page.evaluate(() => !document.querySelector("dialog[open]")), 3000), "Back closes an open dialog");
  ok(await page.evaluate(() => window.ValkBack()) === false, "with nothing open, Back is left to the phone");
  // an invoice from a PO: PDF and Word are handed to the phone, the bar offers to share the PDF
  await page.click("#tabInv"); await page.setInputFiles("#file", PO); await page.waitForSelector("article.po h3", { timeout: 20000 });
  await page.click("button[data-act=download]");
  ok(await wait(() => page.evaluate(() => window.__saved.length >= 1)), "the invoice PDF is handed to the phone");
  const saved = await page.evaluate(() => window.__saved);
  ok(/^VALKYRYS 70-\d{4}\.pdf$/.test(saved[0]) && fs.statSync(path.join(OUT, saved[0])).size > 20000 && fs.readFileSync(path.join(OUT, saved[0])).subarray(0, 5).toString() === "%PDF-", "it is invoice 70, a real PDF", saved);
  ok(await page.isVisible("#andBar") && await page.isVisible("#andShare"), "a bar says where it was saved and offers to share the PDF");
  await page.click("#andShare");
  ok(JSON.stringify(await page.evaluate(() => window.__fsShared)) === JSON.stringify([["Facturen/" + saved[0]]]), "sharing passes the saved PDF on", await page.evaluate(() => window.__fsShared));
  ok(fs.existsSync(path.join(OUT, "store/Facturen", saved[0])), "the invoice is kept in the app's own invoice folder too");
  await page.click("button[data-act=download-docx]");
  ok(await wait(() => page.evaluate(() => window.__saved.some((n) => n.endsWith(".docx")))), "the Word file is saved too");
  // updates: the desktop's update screen works on the phone too
  await page.click("#andBar button[aria-label]").catch(() => {});
  await page.click("#tabSettings"); await page.click('#setTabs [data-stab="upd"]'); await page.click("#updCheck");
  ok(await wait(() => page.isVisible("#updInstall")), "Settings > Updates finds the newer version and offers to install it");
  await page.click("#updInstall");
  ok(await wait(() => page.isVisible("#updRestart")), "after the download it offers the last step");
  await page.click("#updRestart");
  ok(await page.evaluate(() => window.__restarted) === 1, "which hands the update to the phone's installer");
  // Documents: the invoice from the app's folder; e-mail: connect a mailbox (fake server), a PO waits in the mail, download it
  await page.click("#tabInv"); await page.click('#tabs [data-tab="docs"]').catch(() => page.click("#tabDocs"));
  ok(await wait(() => page.evaluate(() => !!document.querySelector('#docsList li[data-nr^="70-"]'))), "Documents lists invoice 70 from the app's folder");
  ok(fs.existsSync(path.join(OUT, "store/Inkooporders/PO-008148.pdf")), "the PO picked from the phone's files is kept in the app's PO folder");
  ok(await wait(() => page.evaluate(() => !!document.querySelector('#docsList li[data-nr^="70-"]') && !/staat niet in de map/.test(document.querySelector("#docsView, main").innerText)), 6000), "so Documents has the invoice together with its PO");
  const F = require("./fake_imap.js"), PASS = "geheim 1", pdf2 = fs.readFileSync(path.join(__dirname, "../realpo/PO-006344.pdf"));
  const imap = await F.start({ users: { "jan@firma.example": PASS }, boxes: { INBOX: [{ uid: 4, date: new Date(Date.now() - 86400000), subject: "Inkooporder PO-006344", raw: F.poMail({ po: "006344", pdf: pdf2 }) }], Sent: [] }, sentBox: "Sent" });
  const smtp = await F.startSmtp({ users: { "jan@firma.example": PASS } });
  await page.click("#tabSettings"); await page.click('#setTabs [data-stab="mail"]');
  ok(await page.isVisible("#mailPanel"), "Settings has the e-mail connections");
  await page.click("#mailAdd"); await page.click('.mprov label:has(input[value="imap"])');
  await page.fill("#mailUser", "jan@firma.example"); await page.fill("#mailPass", PASS); await page.fill("#mailHost", "127.0.0.1:" + imap.port); await page.click("#mailSave");
  ok(await wait(() => page.evaluate(() => !document.querySelector("#mailDlg").open && !!document.querySelector("#mailList li"))), "a mailbox is connected", await page.textContent("#mailErr").catch(() => ""));
  const mj = () => JSON.parse(fs.readFileSync(path.join(OUT, "store/mail.json"), "utf8"));
  ok(mj().accounts[0].pass.startsWith("sim:") && !JSON.stringify(mj()).includes(PASS), "the password is stored only as the phone encrypted it");
  await page.click("#tabInv");
  ok(await wait(() => page.isVisible('#mailNotes [data-mnote="found"]')), "the Invoices tab says a new PO waits in the mail");
  await page.click('#mailNotes [data-mnote-act="dl"]');
  ok(await wait(() => fs.existsSync(path.join(OUT, "store/Inkooporders/PO-006344.pdf"))), "Download puts it in the app's PO folder");
  ok(fs.readFileSync(path.join(OUT, "store/Inkooporders/PO-006344.pdf")).equals(pdf2), "byte for byte the PDF from the mail");
  ok(!imap.log.some((l) => /STORE|APPEND|\bSELECT\b/i.test(l)), "the mailbox is only read");
  // send the invoice by e-mail from Documents
  const j = mj(); j.accounts[0].smtp = { host: "127.0.0.1", port: smtp.port }; fs.writeFileSync(path.join(OUT, "store/mail.json"), JSON.stringify(j));
  await page.click('#tabs [data-tab="docs"]').catch(() => page.click("#tabDocs")); await page.click("#docsSendStart"); await page.click("#sendBarUnsent"); await page.click("#sendBarGo");
  await page.waitForSelector("#sendFields"); await page.fill("#sendTo", "facturen@piguillet.nl"); await page.fill("#sendSubj", "{Factuur} {nummers}"); await page.fill("#sendText", "Hierbij."); await page.click("#sendSubmit");
  ok(await wait(() => smtp.sent.length === 1), "the invoice is sent by e-mail", await page.textContent("#sendErr").catch(() => ""));
  if (smtp.sent.length) {
    const got = require("../electron-app/mailfetch.js").parseMail(smtp.sent[0].data);
    ok(got.attachments.length === 1 && got.attachments[0].data.equals(fs.readFileSync(path.join(OUT, "store/Facturen", saved[0]))) && /^Factuur 70-/.test(got.subject), "with the PDF from the app's folder attached", [got.subject, got.attachments.map((a) => a.name)]);
  }
  ok(await wait(() => imap.log.some((l) => /APPEND/i.test(l))), "and a copy goes into the mailbox's Sent folder");
  imap.close(); smtp.close();
  // a PDF shared to Valkyrys from another app lands on the Invoices tab as a new card, and in the PO folder
  await page.click("#tabStats");
  await page.evaluate((b64) => window.__simShare("PO-006475.pdf", b64), fs.readFileSync(path.join(__dirname, "../realpo/PO-006475.pdf")).toString("base64"));
  ok(await wait(() => page.evaluate(() => [...document.querySelectorAll("article.po h3")].some((h) => /006475/.test(h.textContent)) && document.querySelector("#tabInv").getAttribute("aria-selected") === "true")), "a PDF shared from another app opens as a card on the Invoices tab");
  ok(await wait(() => fs.existsSync(path.join(OUT, "store/Inkooporders/PO-006475.pdf"))), "and is kept in the PO folder");
  ok(/Delen of „Openen met”/.test(await page.textContent(".dhint")), "the hint speaks of adding and sharing, not dragging");
  // deleting an invoice: gone from the app's folder and from Downloads/Valkyrys
  await page.click("#tabDocs"); await page.waitForSelector('#docsList li[data-nr^="70-"] button[data-deldoc]');
  ok(await page.isVisible("#bars") , "(the update bar is still on screen)");
  await page.evaluate(() => document.querySelector('#docsList li[data-nr^="70-"] button[data-deldoc]').scrollIntoView({ block: "center" })); // out from under the bottom bar, as a finger would scroll
  await page.click('#docsList li[data-nr^="70-"] button[data-deldoc]'); await page.waitForSelector("#delDlg[open]");
  ok(/ook de kopie in Downloads\/Valkyrys/.test(await page.textContent("#delDlg")), "the delete question says the copy in Downloads goes too");
  await page.click("#delGo");
  ok(await wait(() => !fs.existsSync(path.join(OUT, "store/Facturen", saved[0])) && !fs.existsSync(path.join(OUT, saved[0]))), "the invoice PDF is gone from the app's folder and from Downloads/Valkyrys", await page.evaluate(() => window.__dlDeleted));
  ok(await wait(() => page.evaluate(() => !document.querySelector('#docsList li[data-nr^="70-"]:not(.po-only)'))), "and from Documents");
  // a purchase order without an invoice can be deleted from Documents too
  await page.waitForSelector('#docsList li.po-only[data-po="PO-006475"] button[data-delpo]');
  await page.evaluate(() => document.querySelector('#docsList li.po-only[data-po="PO-006475"] button[data-delpo]').scrollIntoView({ block: "center" }));
  let asked = ""; page.once("dialog", (d) => { asked = d.message(); d.accept(); });
  await page.click('#docsList li.po-only[data-po="PO-006475"] button[data-delpo]');
  ok(await wait(() => !fs.existsSync(path.join(OUT, "store/Inkooporders/PO-006475.pdf")) && page.evaluate(() => !document.querySelector('#docsList li.po-only[data-po="PO-006475"]'))), "a PO without invoice has a bin: after the question it is gone from Documents and the PO folder", asked);
  ok(asked === "PO-006475.pdf verwijderen?", "the question names the file", asked);
  ok(errs.length === 0, "no page errors: " + errs.join(" | "));
  await page.waitForTimeout(500); await c.app.close();
  // after a restart everything is still there
  ({ page, errs } = await c.launch()); await page.waitForSelector("#lockScreen.lk-phone");
  ok(await page.evaluate(() => document.body.inert === true), "after a restart the app is locked");
  await page.click('#lockScreen .lk-pad button[data-d="9"]'); await page.click('#lockScreen .lk-pad button[data-act="del"]');
  for (const d of "1234") await page.click(`#lockScreen .lk-pad button[data-d="${d}"]`);
  ok(await wait(() => page.evaluate(() => !document.querySelector("#lockScreen")), 5000), "the PIN on the pad opens it");
  await page.waitForSelector("#tabInv"); await page.click("#tabInv");
  ok(await wait(() => page.evaluate(() => /70-\d{4}/.test(document.querySelector(".nextbox").innerText))), "the data is still there (70 is free again after the delete)", await page.evaluate(() => document.querySelector(".nextbox").innerText));
  await page.click("#tabSettings");
  ok(await page.isVisible('#setTabs [data-stab="pin"], #setTabs [data-stab="lock"], #setTabs [data-stab="sec"]'), "Settings has the PIN tab");
  ok(await page.evaluate(() => !document.querySelector("dialog[open]") && !document.querySelector(".lk-langs")), "and nothing of the first start is asked again");
  ok(errs.length === 0, "no page errors after the restart: " + errs.join(" | "));
};
