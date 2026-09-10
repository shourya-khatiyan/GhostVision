# Firefox notes (stretch)

The prototype targets Chrome MV3 first. Firefox support is a documented stretch
because two APIs differ:

- **Offscreen documents**: Chrome-only. Firefox has no `chrome.offscreen`. On
  Firefox, run the WebGPU vision + OCR inside the background page (Firefox MV3
  still allows a non-service-worker background) or a hidden extension tab.
- **`captureVisibleTab`**: available in Firefox as `browser.tabs.captureVisibleTab`,
  same semantics.
- **WebGPU**: enable `dom.webgpu.enabled`; otherwise `onnxruntime-web` falls back
  to WASM automatically (already handled in `perception/vision.ts`).

Everything else (content script, DOM extraction, privacy engine, executor,
server) is browser-agnostic. Porting is mostly swapping the offscreen host and
using the `browser.*` promise API via a small polyfill.
