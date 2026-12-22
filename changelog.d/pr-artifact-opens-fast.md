---
section: fixes
---

- **A pull request artifact page opens without checking its comparison again.** The CLI makes or checks the comparison before it writes the page, and the page now presents it as written, with the review the CLI made of it, instead of running its JavaScript engine first. A page of a 4 MB API comparison was blank for seconds. The engine starts only when something needs it, such as swapping the sides. About this projection now says the comparison was checked when the page was made.
- **A long API list shows as soon as a short one.** The API renderer draws the rows its frame opens on first, and the rest right after they are shown.
