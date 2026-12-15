---
'@stream-io/stream-agents-react': patch
---

- OpenUI runs on `@openuidev/react-lang` 1.3 and `@openuidev/react-ui` 0.20. Update both peer dependencies together: `@openuidev/react-lang@~1.3.0` and `@openuidev/react-ui@~0.20.3` (which needs `@openuidev/react-headless` 0.18.2 to 0.20). Charts leave a gap for a missing value instead of drawing 0, `ScatterChart` shows its axis labels, and `Tabs` and `Accordion` open on their first item. With `@openuidev/react-ui` 0.20.5, small decimal axis labels no longer repeat and grouped `BarChart`s can stack series beside standalone bars.
