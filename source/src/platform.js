// Caldwell Notes — platform detection (iPhone / iPad / Android).
// iPadOS 13+ Safari asks for desktop sites by default and reports itself as a Mac; a Mac with a touch screen
// (maxTouchPoints > 1) is an iPad. Safari does not expose navigator.deviceMemory, so memory can't be read directly.
export function detectIOS(nav = globalThis.navigator) {
  if (!nav) return false;
  const ua = nav.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  const platform = nav.platform || '';
  return (/Mac/i.test(platform) || /Macintosh/i.test(ua)) && (nav.maxTouchPoints || 0) > 1;
}
export function detectMobile(nav = globalThis.navigator) {
  const ua = (nav && nav.userAgent) || '';
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || detectIOS(nav);
}
