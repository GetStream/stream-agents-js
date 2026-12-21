/** Declarative `ui:` configuration in `agent.yaml`. */
export interface UIDeclaration {
  /** openui, the default, or a2ui. */
  format?: 'openui' | 'a2ui';
  /**
   * Restricts the built-in component catalog to the named components. In OpenUI their required
   * child types come along; in A2UI it names the basic catalog's components and functions, and
   * nothing else is offered.
   */
  keep?: string[];
  components?: string;
  blueprints?: string;
  patchMode?: boolean;
  voiceUI?: boolean;
  rules?: string[];
}

/** Portable cross-SDK component definition (`ui/components.json`). */
export interface UIPortableComponent {
  name: string;
  description: string;
  parameters?: {
    type: string;
    properties?: Record<
      string,
      {
        type: string;
        format?: string;
        description?: string;
        enum?: string[];
        items?: unknown;
      }
    >;
    required?: string[];
    'x-order'?: string[];
  };
  events?: { name: string; description?: string }[];
  slots?: string[];
}

/** Canonical layout recipe (`ui/blueprints.yaml`). */
export interface UIBlueprint {
  name: string;
  when: string;
  order: string[];
  rules?: string[];
  example?: string;
}
