---
"@pretable/ui": patch
---

Five header fixes. End-aligned labels keep clear of the filter and menu buttons in right-to-left text however the direction was set; before, only a `dir` attribute counted, and the CSS `direction` property left up to 6px of the label under a button's hit area. In a sorted column too narrow for its arrow, the arrow is no longer drawn underneath a button: it is hidden while the buttons show. On touch the buttons always show, so there a sorted column too narrow for the arrow shows no arrow. The last column's label now stops the same distance from the buttons as every other column's. In a grid whose columns mirror in right-to-left text, the buttons' hit areas now mirror too, so they no longer reach over the label. With several columns sorted, each arrow's priority number now sits beside it on every page; a CSS reset that makes `svg` a block used to push the number below the arrow.
