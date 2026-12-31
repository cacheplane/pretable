---
"@pretable/ui": patch
"@pretable/react": patch
---

Header filter and menu buttons no longer cover the label. On right-aligned columns they sit on the label's empty side, and in any column a label without room truncates while they show. Two buttons in a column under 52px now stay inside it instead of reaching over the next header. The header's left pinned seam lines up with the body when columns are pinned on both sides. Pivot detail dialogs centre themselves when a CSS reset in a cascade layer, such as Tailwind's preflight, zeroes dialog margins; an unlayered reset still wins.
