## add
1. Added reusable CSS tooltip modifiers (`data-tooltip-pos="bottom"`, `data-tooltip-align="left|right"`, `data-tooltip-wide`) for flexible placement and width without per-selector overrides.
2. Added a `[data-tooltip]` to the homepage share button (`.header-social-link.icon-only-copy`, showing `分享本站` / `已複製！` on desktop while staying suppressed on touch devices) and tap-to-toggle tooltip support for `.article-reading-stats` on touch devices.

## change / update
1. Switched `#sys-loader-cancel` and `.article-reading-stats` (`LV1`–`LV5`, centered above the icon) from native `title` to custom `[data-tooltip]`, updated `#modal-text-scale-btn` to dynamically show the active scale (`字體 100%` / `110%` / `125%`) via shared `TEXT_SCALE_SIZES`, removed tooltips from `#theme-toggle`, and kept native `title` on Markdown links.
2. Upgraded unlocked project cards (external and series), directory articles, prev/next nav cards, changelog entries, and top navigation capsule controls (prev/next, back to directory/list, and history back) to native `<a href>` links with plain-left-click SPA interception (`isPlainLeftClick()`), enabling bottom-left URL preview, middle/Ctrl-click new-tab opening, and accurate iOS long-press previews.

## fix
1. Delayed marquee pause until overlay entrance completes (`260ms`) and immediately resumed with elapsed-time compensation when the last overlay starts closing, eliminating visible freeze/jump glitches during modal transitions.
2. Tightened `.article-reading-stats` upward tooltip positioning (`bottom: calc(100% + 6px)`) so it is no longer clipped by `.modal-top-bar`, added `isPlainLeftClick()` guarding to `handleSpaLink()` for internal Markdown SPA links, aligned `escapeHtml` attribute escaping in changelog links, and clamped stored text-scale indices.
