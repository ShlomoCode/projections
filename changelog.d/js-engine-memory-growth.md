---
section: viewer
---

- **Pull request artifact pages of large comparisons open faster**. GitHub's artifact preview runs no WebAssembly, so the page runs the Engine as JavaScript, whose memory was copied whole each time it grew, usually by 64 KiB. It now grows into reserved room, so it's copied a few times instead of hundreds.
