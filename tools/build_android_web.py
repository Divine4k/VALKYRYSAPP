# The web app for the phone: app/web (tools/build_app.py) with the phone's stand-ins (app/android-shim.js) in place of the desktop ones
#   python3 tools/build_android_web.py          -> android/app/src/main/assets/web
# In the GitHub build the libraries come from npm: NPM_TOOLS=<node_modules> PDFJS_BUILD=<pdfjs-dist/legacy/build>
# vendor/android-node.js = the desktop app's mail code (electron-app/mailfetch.js, unchanged) made to run in the page: a small require(),
# the Buffer library (app/android-node/buffer.js + its two helpers, copies of the npm packages) and stand-ins for fs/net/tls/crypto (shims.js).
import os, shutil, subprocess, sys
SP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
subprocess.check_call([sys.executable, f"{SP}/tools/build_app.py"])
D = f"{SP}/android/app/src/main/assets/web"
shutil.rmtree(D, ignore_errors=True); os.makedirs(os.path.dirname(D), exist_ok=True)
shutil.copytree(f"{SP}/app/web", D)
rd = lambda p: open(f"{SP}/{p}", encoding="utf-8").read()
mod = lambda name, src, pre="": f'def("{name}", function (module, exports, require) {{\n{pre}{src}\n}});\n'
node = ("/* built by tools/build_android_web.py */\n(function () {\nconst defs = {}, cache = {};\n"
        "function def(name, fn) { defs[name] = fn; }\n"
        "function require(name) { if (cache[name]) return cache[name].exports; if (!defs[name]) throw new Error('no module ' + name); const m = cache[name] = { exports: {} }; defs[name](m, m.exports, require); return m.exports; }\n"
        + "".join(mod(n, rd(f"app/android-node/{n}.js")) for n in ("base64-js", "ieee754", "buffer"))
        + rd("app/android-node/shims.js") + "\n"
        # in the page setTimeout gives a number; Node code calls .unref() on what it returns
        + mod("mailfetch", rd("electron-app/mailfetch.js"), 'const Buffer = require("buffer").Buffer;\nconst setTimeout = (f, ms, ...a) => { const id = window.setTimeout(f, ms, ...a); return { id, unref() {} }; };\n')
        + "window.ValkNode = { require };\n})();\n")
open(f"{D}/vendor/android-node.js", "w", encoding="utf-8").write(node)
shim = rd("app/android-shim.js")
open(f"{D}/vendor/local-shim.js", "w", encoding="utf-8").write(node + shim)
os.remove(f"{D}/vendor/android-node.js")
shutil.copy(f"{SP}/app/android-lock.js", f"{D}/vendor/android-lock.js")
shutil.copy(f"{SP}/app/android-i18n.js", f"{D}/vendor/android-i18n.js")
html = open(f"{D}/index.html", encoding="utf-8").read()
for after, tag, before in (('<script src="js/boot-lock.js"></script>', '<script src="vendor/android-lock.js"></script>\n', True), ('<script src="i18n/pl.js"></script>', '\n<script src="vendor/android-i18n.js"></script>', False)):
    assert html.count(after) == 1, after
    html = html.replace(after, tag + after if before else after + tag)
open(f"{D}/index.html", "w", encoding="utf-8").write(html)
print("android web ->", D)
