import type { SymbolEdge, SymbolNode } from '../types.js';

/**
 * The symbol graph: declarations as nodes, references as directed edges.
 *
 * Reachability semantics: a BFS from the entry-point set follows outgoing
 * edges. Importing a symbol executes its module's top-level code, so when a
 * symbol becomes reachable its containing module node becomes reachable too
 * (and with it any symbols the module references at top level).
 */
export class SymbolGraph {
  private readonly nodes = new Map<string, SymbolNode>();
  private readonly outgoing = new Map<string, SymbolEdge[]>();
  private readonly incoming = new Map<string, SymbolEdge[]>();
  /** symbol id -> module node id of its containing file. */
  private readonly moduleOf = new Map<string, string>();

  addNode(node: SymbolNode): void {
    const existing = this.nodes.get(node.id);
    if (existing) {
      // Merged declarations (e.g. interface + const of the same name): keep widest span.
      existing.line = Math.min(existing.line, node.line);
      existing.endLine = Math.max(existing.endLine, node.endLine);
      existing.bytes += node.bytes;
      existing.exported = existing.exported || node.exported;
      existing.angular = existing.angular ?? node.angular;
      return;
    }
    this.nodes.set(node.id, node);
  }

  addEdge(edge: SymbolEdge): void {
    if (edge.from === edge.to) return;
    push(this.outgoing, edge.from, edge);
    push(this.incoming, edge.to, edge);
  }

  linkToModule(symbolId: string, moduleId: string): void {
    this.moduleOf.set(symbolId, moduleId);
  }

  getNode(id: string): SymbolNode | undefined {
    return this.nodes.get(id);
  }

  allNodes(): SymbolNode[] {
    return [...this.nodes.values()];
  }

  edgesFrom(id: string): SymbolEdge[] {
    return this.outgoing.get(id) ?? [];
  }

  edgesTo(id: string): SymbolEdge[] {
    return this.incoming.get(id) ?? [];
  }

  /**
   * BFS from `entryIds`. Returns the reached set and a parent map
   * (child id -> edge that first reached it) usable for `explain` traces.
   */
  reach(entryIds: Iterable<string>): { reached: Set<string>; parents: Map<string, SymbolEdge> } {
    const reached = new Set<string>();
    const parents = new Map<string, SymbolEdge>();
    const queue: string[] = [];

    const enqueue = (id: string, via?: SymbolEdge): void => {
      if (reached.has(id) || !this.nodes.has(id)) return;
      reached.add(id);
      if (via) parents.set(id, via);
      queue.push(id);
    };

    for (const id of entryIds) enqueue(id);

    while (queue.length > 0) {
      const current = queue.shift() as string;
      for (const edge of this.edgesFrom(current)) enqueue(edge.to, edge);
      // Reaching a symbol executes its module's top-level code.
      const moduleId = this.moduleOf.get(current);
      if (moduleId) {
        enqueue(moduleId, {
          from: current,
          to: moduleId,
          reason: 'module-toplevel',
        });
      }
    }
    return { reached, parents };
  }
}

function push(map: Map<string, SymbolEdge[]>, key: string, edge: SymbolEdge): void {
  const list = map.get(key);
  if (list) list.push(edge);
  else map.set(key, [edge]);
}
