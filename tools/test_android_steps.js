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
  ok(JSON.stringify(await page.evaluate(() => window.__shared)) === JSON.stringify([["content://sim/" + encodeURIComponent(saved[0])]]), "sharing passes the saved PDF on", await page.evaluate(() => window.__shared));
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
  ok(errs.length === 0, "no page errors: " + errs.join(" | "));
  await page.waitForTimeout(500); await c.app.close();
  // after a restart everything is still there
  ({ page, errs } = await c.launch()); await page.waitForSelector("#tabInv"); await page.click("#tabInv");
  ok(await wait(() => page.evaluate(() => /71-\d{4}/.test(document.body.innerText))), "after a restart the next invoice is 71");
  ok(await page.evaluate(() => !document.querySelector("dialog[open]") && !document.querySelector(".lk-langs")), "and nothing of the first start is asked again");
  ok(errs.length === 0, "no page errors after the restart: " + errs.join(" | "));
};
