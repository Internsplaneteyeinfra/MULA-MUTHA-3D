// Test-only: replaces Vite's HMR client so file saves cannot reload the page under test.
export const VITE_CLIENT_STUB = `
const noop = () => {};
export function createHotContext() {
  return { accept: noop, acceptExports: noop, dispose: noop, prune: noop, invalidate: noop, on: noop, off: noop, send: noop, decline: noop, data: {} };
}
const sheets = new Map();
export function updateStyle(id, css) {
  let el = sheets.get(id);
  if (!el) { el = document.createElement("style"); el.setAttribute("type", "text/css"); el.setAttribute("data-vite-dev-id", id); document.head.appendChild(el); sheets.set(id, el); }
  el.textContent = css;
}
export function removeStyle(id) { const el = sheets.get(id); if (el) { el.remove(); sheets.delete(id); } }
export function injectQuery(url) { return url; }
export class ErrorOverlay extends HTMLElement {}
`;
export async function blockHmr(page) {
  await page.route(/\/@vite\/client(\?.*)?$/, (route) => route.fulfill({ status: 200, contentType: "application/javascript", body: VITE_CLIENT_STUB }));
}
