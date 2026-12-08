// src/app/view-mode/browser-kind.js — is this a computer's browser or a phone's?
// The owner: the view switch depends only on the browser, not on a mouse.
// navigator.userAgentData.mobile where the browser gives it (Chromium), else
// the user-agent string's phone/tablet words. An iPad that reports itself as a
// Mac counts as a computer.
const PHONE = /Mobi|Android|iPhone|iPad|iPod/i;

export function isDesktopBrowser(nav){
  if (!nav) return false;
  const d = nav.userAgentData;
  if (d && typeof d.mobile === "boolean") return !d.mobile;
  return !PHONE.test(String(nav.userAgent || ""));
}
