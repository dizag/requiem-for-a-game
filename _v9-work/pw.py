# _v9-work/pw.py — run the Playwright gates with the CACHED chromium build.
#
# The installed playwright wants chromium build 1248, but only 1234 is in the
# cache (no download without the owner's OK). Importing this module patches
# BrowserType.launch so every chromium launch gets that executable_path.
#
#   gate of its own:   sys.path.insert(0, <_v9-work>); import pw
#   any existing gate: python3 -I _v9-work/pw.py test-pvp-kill.py
#   (the gate file itself stays untouched)
# PAC_CHROME=<path> overrides the binary.
import os, sys, runpy
from playwright.sync_api._generated import BrowserType

EXE = os.environ.get("PAC_CHROME",
    "/Users/dizag/Library/Caches/ms-playwright/chromium_headless_shell-1234/"
    "chrome-headless-shell-mac-arm64/chrome-headless-shell")

_launch = BrowserType.launch
def _patched(self, *a, **kw):
    if self.name == "chromium" and os.path.exists(EXE):
        kw.setdefault("executable_path", EXE)
    return _launch(self, *a, **kw)
BrowserType.launch = _patched

if __name__ == "__main__":
    script = os.path.abspath(sys.argv[1])
    sys.argv = [script] + sys.argv[2:]
    runpy.run_path(script, run_name="__main__")
