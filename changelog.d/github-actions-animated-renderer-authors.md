---
section: renderer-authors
---

- **`RendererEnvironment.capture` says a frame is drawn into an image**. Hosts set `capture: true` while drawing a frame for `--png`, `--apng` or `--frames`; interactive views leave it out. A renderer that opens fitted in a person's view, below its readable text size, can keep that size in a picture instead. The kit exposes it as `useCapture()`.
