---
"@pretable/react": patch
"@pretable/ui": patch
---

A row can no longer grow without end and hang the page. Content that fills its cell, such as an editor with a validation error or a custom renderer with `height: 100%`, fed the row's current height back into the next measurement, so text painting even a fraction of a pixel past its line made every pass taller. Whether that happened depended on the page's font and browser. Such a row now takes the height its content needs, and comes back down when the content gets shorter. It does not shrink while a cell in it is being edited.

Wrapped rows are also measured again when their layout moves after the grid rendered: when a transition on a column's width ends, including the near-zero one a common reduced-motion reset gives every element, and when a web font finishes loading. Both used to leave rows at the wrong height for good.
