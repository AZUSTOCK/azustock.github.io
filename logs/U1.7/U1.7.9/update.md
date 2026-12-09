## add
1. Added reusable CSS tooltip modifiers (`data-tooltip-pos="bottom"`, `data-tooltip-align="left|right"`, `data-tooltip-wide`) for flexible placement and width without per-selector overrides.

## change / update
1. Switched `#sys-loader-cancel` and `.article-reading-stats` (`LV1`–`LV5`, centered above the icon) from native `title` to custom `[data-tooltip]`, removed tooltips from `#theme-toggle`, and kept native `title` on Markdown links.
2. Upgraded unlocked external-link project cards to use a full-card native `<a class="card-link-overlay">` (keeping `.tag` pills clickable above it) so hovering shows the browser's bottom-left URL preview and supports middle/right-click opening.

## fix
1. Delayed marquee pause until overlay entrance completes (`260ms`) and immediately resumed with elapsed-time compensation when the last overlay starts closing, eliminating visible freeze/jump glitches during modal transitions.
