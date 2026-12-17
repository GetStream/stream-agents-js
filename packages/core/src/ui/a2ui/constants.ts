// The compiler for `ui.format: a2ui`, the same as the Go SDK's (sdks/go/agents/ui_a2ui.go): the
// prompt stream-chat-swift's A2UI renderer writes for itself, so the agent is told what the apps
// draw. Both are held to sdks/testdata/ui/concierge-a2ui.instructions.txt.

export const A2UI_FENCE = 'ui:a2ui@1.0';

/**
 * The id the apps' A2UI renderers give the basic catalog with the app's components beside its own
 * (A2UIRenderer.defaultCatalogId in stream-chat-swift).
 */
export const A2UI_CATALOG_ID = 'getstream.io:app-catalog';

export const A2UI_IDENTIFIER = /^[\p{L}_][\p{L}\p{N}_]*$/u;
