---
"@pretable/react": patch
---

Pasting into a focused cell, and copying from a remote grid, now work in Firefox. Firefox sends those events to the page body instead of the focused cell, so the grid never saw them.
