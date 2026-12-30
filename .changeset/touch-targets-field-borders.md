---
"@pretable/ui": patch
"@pretable/react": patch
---

On touch screens, grid controls now have hit areas up to 44px and never under 24px, and fields use at least 16px text so iOS does not zoom. A new `--pretable-control-border` token gives fields, pickers and checkboxes a 3:1 border in every shipped theme.
