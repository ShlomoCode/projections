---
section: behaviour-changes
---

- **The new `status-glyphs` check fails change status drawn as a text glyph** (#1507). `projections check` and the renderer test helpers fail a renderer that draws `+`, `−`, `-`, `~`, `→` or `−/+` before a status word (`− Removed`), or, where a change is marked, as the status alone, before what changed (`+ lodash`) or before a count (`~3`). Draw the kit's change icon (`statusIcons`) beside the word, or its circled variant where only an icon fits; the kit's `ValueList`, `ValueMark`, `ValueChange` and `Chip` signs now do. Text glyphs (`statusGlyphs`, `listSigns`) stay for plain text such as titles. See [decision 0037](.decisions/0037-status-icons-never-text-glyphs.md).
