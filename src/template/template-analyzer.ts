import fs from 'node:fs';
import path from 'node:path';
import {
  CssSelector,
  SelectorMatcher,
  parseTemplate,
  tmplAstVisitAll,
  TmplAstRecursiveVisitor,
  RecursiveAstVisitor,
  type TmplAstNode,
  type TmplAstElement,
  type TmplAstTemplate,
  type TmplAstBoundText,
  type TmplAstBoundAttribute,
  type TmplAstBoundEvent,
  type TmplAstIfBlock,
  type TmplAstForLoopBlock,
  type TmplAstSwitchBlock,
  type AST,
  type BindingPipe,
} from '@angular/compiler';
import type { BuildContext } from '../graph/builder.js';
import { log } from '../util/logger.js';
import { relPath } from '../util/paths.js';

interface MatchableDirective {
  id: string;
  selector: string;
}

/**
 * Template pass: for every component template (inline or external), find which
 * component/directive selectors and pipe names it uses, and add edges from the
 * declaring component to the used symbols.
 *
 * This is the edge generic TS tools cannot follow: `<app-widget>` in HTML to
 * `WidgetComponent` in TypeScript.
 */
export function analyzeTemplates(ctx: BuildContext): void {
  const matcher = new SelectorMatcher<MatchableDirective>();
  const pipesByName = new Map<string, string>();

  for (const node of ctx.graph.allNodes()) {
    if (node.kind === 'component' || node.kind === 'directive') {
      const selector = node.angular?.selector;
      if (selector) {
        try {
          for (const css of CssSelector.parse(selector)) {
            matcher.addSelectables([css], { id: node.id, selector });
          }
        } catch {
          log.warn(`Could not parse selector "${selector}" of ${node.id}; skipping matching.`);
        }
      }
    } else if (node.kind === 'pipe' && node.angular?.pipeName) {
      pipesByName.set(node.angular.pipeName, node.id);
    }
  }

  for (const component of ctx.components) {
    const template = readTemplate(component, ctx);
    if (template === undefined) continue;

    const parsed = parseTemplate(template.source, template.filePath, {
      preserveWhitespaces: false,
      leadingTriviaChars: [],
    });
    if (parsed.errors && parsed.errors.length > 0) {
      log.warn(
        `Template of ${component.id} has ${parsed.errors.length} parse error(s); analyzing best-effort.`,
      );
    }

    const usage = collectTemplateUsage(parsed.nodes);

    for (const element of usage.elements) {
      matcher.match(element.cssSelector, (_selector, directive) => {
        ctx.graph.addEdge({
          from: component.id,
          to: directive.id,
          reason: 'template-selector',
          at: `${template.relFilePath}:${element.line}`,
        });
      });
    }

    for (const pipe of usage.pipes) {
      const pipeId = pipesByName.get(pipe.name);
      if (pipeId) {
        ctx.graph.addEdge({
          from: component.id,
          to: pipeId,
          reason: 'template-pipe',
          at: `${template.relFilePath}:${pipe.line}`,
        });
      }
    }

    // Selector-shaped strings inside templates can also indicate dynamic usage
    // elsewhere; record custom element tags so SUSPECT rules can see them.
    for (const element of usage.elements) {
      if (element.tagName && element.tagName.includes('-')) {
        ctx.patterns.recordString(template.relFilePath, element.line, element.tagName);
      }
    }
  }
}

function readTemplate(
  component: {
    id: string;
    absFilePath: string;
    relFilePath: string;
    inlineTemplate?: string;
    templateUrl?: string;
  },
  ctx: BuildContext,
): { source: string; filePath: string; relFilePath: string } | undefined {
  if (component.inlineTemplate !== undefined) {
    return {
      source: component.inlineTemplate,
      filePath: component.absFilePath,
      relFilePath: component.relFilePath,
    };
  }
  if (component.templateUrl) {
    const templatePath = path.resolve(path.dirname(component.absFilePath), component.templateUrl);
    if (!fs.existsSync(templatePath)) {
      log.warn(`templateUrl of ${component.id} not found: ${component.templateUrl}; skipping.`);
      return undefined;
    }
    return {
      source: fs.readFileSync(templatePath, 'utf8'),
      filePath: templatePath,
      relFilePath: relPath(ctx.root, templatePath),
    };
  }
  return undefined;
}

// ────────────────────────────────────────────────── template AST walking ──

interface ElementUsage {
  tagName: string | null;
  cssSelector: CssSelector;
  line: number;
}

interface PipeUsage {
  name: string;
  line: number;
}

interface TemplateUsage {
  elements: ElementUsage[];
  pipes: PipeUsage[];
}

class PipeCollector extends RecursiveAstVisitor {
  constructor(
    private readonly pipes: PipeUsage[],
    private readonly line: number,
  ) {
    super();
  }

  override visitPipe(ast: BindingPipe, context: unknown): void {
    this.pipes.push({ name: ast.name, line: this.line });
    super.visitPipe(ast, context);
  }
}

class UsageVisitor extends TmplAstRecursiveVisitor {
  readonly elements: ElementUsage[] = [];
  readonly pipes: PipeUsage[] = [];

  override visitElement(element: TmplAstElement): void {
    this.elements.push(this.toUsage(element.name, element));
    super.visitElement(element);
  }

  override visitTemplate(template: TmplAstTemplate): void {
    // Structural directives (*ngIf, *ngFor) desugar to a <ng-template> whose
    // templateAttrs hold the directive attribute; match those too.
    const tag = template.tagName && template.tagName !== 'ng-template' ? template.tagName : null;
    const css = new CssSelector();
    if (tag) css.setElement(tag);
    for (const attr of template.templateAttrs) {
      css.addAttribute(attr.name, typeof attr.value === 'string' ? attr.value : '');
      this.collectExpr((attr as TmplAstBoundAttribute).value, spanLine(attr));
    }
    this.addCommonAttributes(css, template as unknown as TmplAstElement);
    this.elements.push({ tagName: tag, cssSelector: css, line: spanLine(template) });
    super.visitTemplate(template);
  }

  override visitBoundText(text: TmplAstBoundText): void {
    this.collectExpr(text.value, spanLine(text));
    super.visitBoundText(text);
  }

  override visitBoundAttribute(attribute: TmplAstBoundAttribute): void {
    this.collectExpr(attribute.value, spanLine(attribute));
    super.visitBoundAttribute(attribute);
  }

  override visitBoundEvent(event: TmplAstBoundEvent): void {
    this.collectExpr(event.handler, spanLine(event));
    super.visitBoundEvent(event);
  }

  override visitIfBlock(block: TmplAstIfBlock): void {
    for (const branch of block.branches) {
      if (branch.expression) this.collectExpr(branch.expression, spanLine(branch));
    }
    super.visitIfBlock(block);
  }

  override visitForLoopBlock(block: TmplAstForLoopBlock): void {
    this.collectExpr(block.expression, spanLine(block));
    super.visitForLoopBlock(block);
  }

  override visitSwitchBlock(block: TmplAstSwitchBlock): void {
    this.collectExpr(block.expression, spanLine(block));
    for (const switchCase of block.cases) {
      if (switchCase.expression) this.collectExpr(switchCase.expression, spanLine(switchCase));
    }
    super.visitSwitchBlock(block);
  }

  private toUsage(tagName: string, element: TmplAstElement): ElementUsage {
    const css = new CssSelector();
    css.setElement(tagName);
    this.addCommonAttributes(css, element);
    return { tagName, cssSelector: css, line: spanLine(element) };
  }

  private addCommonAttributes(css: CssSelector, element: TmplAstElement): void {
    for (const attr of element.attributes ?? []) {
      css.addAttribute(attr.name, attr.value);
      if (attr.name === 'class') {
        for (const className of attr.value.split(/\s+/).filter(Boolean)) {
          css.addClassName(className);
        }
      }
    }
    for (const input of element.inputs ?? []) css.addAttribute(input.name, '');
    for (const output of element.outputs ?? []) css.addAttribute(output.name, '');
    for (const reference of element.references ?? []) {
      if (reference.value) css.addAttribute(reference.value, '');
    }
  }

  private collectExpr(ast: AST | string | null | undefined, line: number): void {
    if (!ast || typeof ast === 'string') return;
    try {
      ast.visit(new PipeCollector(this.pipes, line));
    } catch {
      // Malformed expression: ignore, template parse already warned.
    }
  }
}

function spanLine(node: { sourceSpan?: { start?: { line?: number } } }): number {
  return (node.sourceSpan?.start?.line ?? 0) + 1;
}

export function collectTemplateUsage(nodes: TmplAstNode[]): TemplateUsage {
  const visitor = new UsageVisitor();
  tmplAstVisitAll(visitor, nodes);
  return { elements: visitor.elements, pipes: visitor.pipes };
}
