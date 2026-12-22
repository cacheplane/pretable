---
"@pretable/core": patch
---

Prepare large remote viewports in smaller batches to keep the grid responsive. Keyboard targets take priority, overlapping requests share work, and obsolete reads are cancelled before dispatch.
