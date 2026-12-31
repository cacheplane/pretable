---
"@pretable/ui": patch
"@pretable/react": patch
---

On touch screens, grid controls have hit areas up to 44px and at least 24px, except two header buttons in a column under 48px, which share its width. Boolean cells and disabled controls keep their drawn size. Fields use at least 16px text so iOS does not zoom, tool panel rows are 44px tall, and Excel's compact rows are 24px. Popovers open upward sooner on touch, and one taller than the room above scrolls instead of losing its top. A new `--pretable-control-border` token gives fields, pickers and checkboxes a 3:1 border in every shipped theme. A custom theme should define it to reach 3:1; without it, fields keep the `--pretable-rule` border they had.
