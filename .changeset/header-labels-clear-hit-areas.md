---
"@pretable/ui": patch
---

A header label never runs under the hit area of a filter or menu button, so a tap or click on any of the label sorts. Before, up to 6px of it did. The label's room now comes from the hit areas themselves, which keep their size, so a label that only just fitted may end in an ellipsis while the buttons show. In a column with no room left, the label is not drawn at all. End-aligned labels in right-to-left text are clear of the buttons too.
