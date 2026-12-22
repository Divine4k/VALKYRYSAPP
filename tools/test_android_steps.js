// the steps of tools/test_android.js
module.exports = async (c) => {
  let { page, errs } = c; const { ok, PO, OUT } = c, fs = require("fs"), path = require("path");
  const wait = async (f, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms;) { if (await f()) return true; await page.waitForTimeout(200); } return false; };
  // first start: language, design, own details with the first invoice number
  await page.click(".lk-langs [data-lang=nl]"); await page.waitForSelector("#tplDlg[open]");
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
  ok(errs.length === 0, "no page errors: " + errs.join(" | "));
  await page.waitForTimeout(500); await c.app.close();
  // after a restart everything is still there
  ({ page, errs } = await c.launch()); await page.waitForSelector("#tabInv"); await page.click("#tabInv");
  ok(await wait(() => page.evaluate(() => /71-\d{4}/.test(document.body.innerText))), "after a restart the next invoice is 71");
  ok(await page.evaluate(() => !document.querySelector("dialog[open]") && !document.querySelector(".lk-langs")), "and nothing of the first start is asked again");
  ok(errs.length === 0, "no page errors after the restart: " + errs.join(" | "));
};
