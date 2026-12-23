/* Phone app: the PIN bridge "window.valkyrysLock" (as electron-app/preload.js gives it), needed before js/boot-lock.js runs.
   The PIN itself is kept and checked by the phone app (MainActivity.java, "PIN lock"). */
(function () {
  var A = window.ValkAndroid; if (!A || !A.pinState) return;
  document.documentElement.classList.add("android");
  var j = function (s) { try { return JSON.parse(s); } catch (e) { return { ok: false, error: "error" }; } }, P = function (v) { return Promise.resolve(v); };
  window.valkyrysLock = {
    state: j(A.pinState()),
    status: function () { return P(j(A.pinState())); },
    verify: function (pin) { return P(j(A.pinVerify(String(pin)))); },
    setup: function (pin) { return P(j(A.pinSetup(String(pin)))); },
    change: function (oldPin, pin) { return P(j(A.pinChange(String(oldPin), String(pin)))); },
    remove: function (oldPin) { return P(j(A.pinRemove(String(oldPin)))); },
    skip: function () { return P(j(A.pinSkip())); },
  };
})();
