import ts from 'typescript';
import type { SymbolKind } from '../types.js';

/**
 * NgRx artifact detection.
 *
 * Artifacts are recognized syntactically by their factory call. Usage edges
 * (dispatch, ofType, select, provideEffects, createReducer's `on(...)`) all
 * reference the artifact identifiers directly, so the generic TypeScript
 * reference walker produces the edges; this module only classifies kinds so
 * reports can say "unused NgRx selector" instead of "unused variable".
 */
const NGRX_FACTORIES: Record<string, SymbolKind> = {
  createAction: 'ngrx-action',
  createActionGroup: 'ngrx-action',
  createSelector: 'ngrx-selector',
  createFeatureSelector: 'ngrx-selector',
  createSelectorFactory: 'ngrx-selector',
  createEffect: 'ngrx-effect',
  createReducer: 'ngrx-reducer',
  createFeature: 'ngrx-reducer',
};

/** Classify a variable declaration's initializer as an NgRx artifact, if any. */
export function ngrxKindOf(initializer: ts.Expression | undefined): SymbolKind | undefined {
  if (!initializer || !ts.isCallExpression(initializer)) return undefined;
  const callee = initializer.expression;
  const name = ts.isIdentifier(callee)
    ? callee.text
    : ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.name)
      ? callee.name.text
      : undefined;
  return name ? NGRX_FACTORIES[name] : undefined;
}
