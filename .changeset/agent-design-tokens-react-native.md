---
'@stream-io/stream-agents-react-native': patch
---

The theme takes the SDK Design System's tokens, in light and dark:

- **Colors from the design system.** `colors` holds the design system's semantic colors by their names there, such as `textPrimary`, `textSecondary`, `accentPrimary`, `borderCoreDefault`, `backgroundCoreElevation1` and `backgroundCoreSurfaceDefault`. Its `accent_blue`, `accent_red`, `black`, `white`, `grey`, `shimmer` and the other old names are gone, and the views draw in the design system's values, such as `#687385` for tertiary text and `#d90d10` for errors. The shimmer over something in progress sweeps in `backgroundCoreApp`. The `AgentColors` type is exported.
- **Synced, not copied by hand.** The colors and the sizes the views are laid out in come from the design-system-tokens repository's React Native build, through `yarn sync-tokens`, which keeps only the tokens the views read, as plain values.
- **Dark.** `darkAgentTheme` is the views' look in the dark. The views don't switch on their own: give it to `AgentThemeProvider`'s `theme` when the app is dark. In it, the composer is `#1c1c1c` on black, and the send button's icon stays white on the accent.
- **Shapes.** `shapes` holds the corners a brand changes: `composer`, `userBubble`, `card`, `banner`, `captionBand` and `menu`. Set one to square its parts or round them more. The `AgentShapes` type is exported.
- **Caret.** `composer.caret` colors the text cursor, from `colors.systemCaret`.
