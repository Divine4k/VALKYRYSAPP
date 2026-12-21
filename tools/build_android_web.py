# The web app for the phone: app/web (tools/build_app.py) with the phone's stand-ins (app/android-shim.js) in place of the desktop ones
#   python3 tools/build_android_web.py          -> android/app/src/main/assets/web
# In the GitHub build the libraries come from npm: NPM_TOOLS=<node_modules> PDFJS_BUILD=<pdfjs-dist/legacy/build>
import os, shutil, subprocess, sys
SP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
subprocess.check_call([sys.executable, f"{SP}/tools/build_app.py"])
D = f"{SP}/android/app/src/main/assets/web"
shutil.rmtree(D, ignore_errors=True); os.makedirs(os.path.dirname(D), exist_ok=True)
shutil.copytree(f"{SP}/app/web", D)
shutil.copy(f"{SP}/app/android-shim.js", f"{D}/vendor/local-shim.js")
print("android web ->", D)
