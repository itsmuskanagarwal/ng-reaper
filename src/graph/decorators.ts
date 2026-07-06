import ts from 'typescript';
import type { AngularMeta } from '../types.js';

const ANGULAR_DECORATORS = new Set(['Component', 'Directive', 'Pipe', 'Injectable', 'NgModule']);

/**
 * Extract Angular decorator metadata from a class declaration, syntactically.
 * Works without the project's node_modules installed (no type resolution needed).
 */
export function extractAngularMeta(node: ts.ClassDeclaration): AngularMeta | undefined {
  const decorators = ts.getDecorators(node) ?? [];
  for (const decorator of decorators) {
    if (!ts.isCallExpression(decorator.expression)) continue;
    const callee = decorator.expression.expression;
    const name = ts.isIdentifier(callee) ? callee.text : undefined;
    if (!name || !ANGULAR_DECORATORS.has(name)) continue;

    const meta: AngularMeta = { decorator: name as AngularMeta['decorator'] };
    const arg = decorator.expression.arguments[0];
    if (arg && ts.isObjectLiteralExpression(arg)) {
      for (const prop of arg.properties) {
        if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) continue;
        const key = prop.name.text;
        const value = prop.initializer;
        switch (key) {
          case 'selector':
            meta.selector = stringValue(value);
            break;
          case 'name': // @Pipe({ name: 'foo' })
            if (name === 'Pipe') meta.pipeName = stringValue(value);
            break;
          case 'standalone':
            meta.standalone = value.kind === ts.SyntaxKind.TrueKeyword;
            break;
          case 'providedIn':
            meta.providedIn =
              stringValue(value) ?? (ts.isIdentifier(value) ? value.text : undefined);
            break;
          case 'template':
            meta.template = stringValue(value);
            break;
          case 'templateUrl':
            meta.templateUrl = stringValue(value);
            break;
        }
      }
    }
    return meta;
  }
  return undefined;
}

function stringValue(node: ts.Expression): string | undefined {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return undefined;
}

/** Map a decorated class to its symbol kind. */
export function kindFromMeta(
  meta: AngularMeta | undefined,
): 'component' | 'directive' | 'pipe' | 'injectable' | 'ngmodule' | 'class' {
  switch (meta?.decorator) {
    case 'Component':
      return 'component';
    case 'Directive':
      return 'directive';
    case 'Pipe':
      return 'pipe';
    case 'Injectable':
      return 'injectable';
    case 'NgModule':
      return 'ngmodule';
    default:
      return 'class';
  }
}
