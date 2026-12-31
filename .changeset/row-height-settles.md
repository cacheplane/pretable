---
"@pretable/react": patch
"@pretable/ui": patch
---

A row can no longer grow without end and hang the page. Content that fills its cell, such as an editor with a validation error or a custom renderer with `height: 100%`, fed the row's current height back into the next measurement, so text painting even a fraction of a pixel past its line made every pass taller. Whether that happened depended on the page's font and browser. Such a row now keeps its height, or grows once to fit its content.
