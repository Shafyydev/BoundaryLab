import type { ScenarioHandler } from "./types.js";

export class ScenarioRegistry {
  private readonly handlers = new Map<string, ScenarioHandler>();

  register(handler: ScenarioHandler): void {
    if (this.handlers.has(handler.id)) {
      throw new Error(`Duplicate scenario ID: ${handler.id}`);
    }
    this.handlers.set(handler.id, handler);
  }

  lookup(id: string): ScenarioHandler {
    const h = this.handlers.get(id);
    if (h === undefined) throw new Error(`Unknown scenario: ${id}`);
    return h;
  }

  list(): readonly ScenarioHandler[] {
    return [...this.handlers.values()];
  }
}
