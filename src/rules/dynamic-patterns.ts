/**
 * Index of string literals and dynamic-API usage across the workspace.
 *
 * Dead-code analysis can be fooled by string-based access: selectors in test
 * beds, `ViewContainerRef.createComponent`, registry lookups by name, etc.
 * We never try to *resolve* those patterns — we detect them and demote the
 * affected findings to SUSPECT instead of SAFE. Correctness over completeness.
 */

export interface StringHit {
  filePath: string;
  line: number;
  text: string;
  /** Hit inside a *.spec.ts / *.test.ts file. */
  inTestFile: boolean;
}

/** Only index short, identifier/selector-shaped strings; everything else is noise. */
const INDEXABLE = /^[A-Za-z][A-Za-z0-9_-]{2,63}$/;

/** Identifiers whose presence in a file signals dynamic component creation / lookup. */
export const DYNAMIC_API_NAMES = new Set([
  'createComponent',
  'ComponentFactoryResolver',
  'resolveComponentFactory',
  'ViewContainerRef',
  'NgComponentOutlet',
]);

export class DynamicPatternIndex {
  private readonly byText = new Map<string, StringHit[]>();
  private readonly dynamicApiFiles = new Map<string, Set<string>>();

  recordString(filePath: string, line: number, text: string, inTestFile = false): void {
    if (!INDEXABLE.test(text)) return;
    const hits = this.byText.get(text);
    const hit = { filePath, line, text, inTestFile };
    if (hits) hits.push(hit);
    else this.byText.set(text, [hit]);
  }

  recordDynamicApi(filePath: string, apiName: string): void {
    const apis = this.dynamicApiFiles.get(filePath);
    if (apis) apis.add(apiName);
    else this.dynamicApiFiles.set(filePath, new Set([apiName]));
  }

  /**
   * String literals matching `text`, excluding the declaring file.
   *
   * `includeTestFiles: false` additionally drops hits from spec files: symbol
   * NAMES in test strings are almost always describe/it titles (noise), while
   * SELECTOR strings in tests (TestBed template overrides) are real dynamic
   * usage signals — callers choose per rule.
   */
  matches(
    text: string | undefined,
    excludeFile: string,
    options: { includeTestFiles: boolean } = { includeTestFiles: true },
  ): StringHit[] {
    if (!text) return [];
    return (this.byText.get(text) ?? []).filter(
      (hit) => hit.filePath !== excludeFile && (options.includeTestFiles || !hit.inTestFile),
    );
  }

  /** Does the workspace use dynamic component creation APIs anywhere? */
  dynamicApiUsage(): { filePath: string; apis: string[] }[] {
    return [...this.dynamicApiFiles.entries()].map(([filePath, apis]) => ({
      filePath,
      apis: [...apis],
    }));
  }
}
