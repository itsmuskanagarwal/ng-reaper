import fs from 'node:fs';
import path from 'node:path';
import type { AnalysisResult, ReaperConfig } from '../types.js';
import { log } from '../util/logger.js';
import { renderHtml } from './html.js';
import { renderMarkdown } from './markdown.js';
import { renderTerminal } from './terminal.js';

/** Render the report in the configured format; write to file or stdout. */
export function emitReport(result: AnalysisResult, config: ReaperConfig): void {
  let content: string;
  switch (config.report) {
    case 'json':
      content = `${JSON.stringify(result, null, 2)}\n`;
      break;
    case 'markdown':
      content = renderMarkdown(result);
      break;
    case 'html':
      content = renderHtml(result);
      break;
    case 'terminal':
      content = renderTerminal(result);
      break;
  }

  if (config.output) {
    const outPath = path.resolve(config.root, config.output);
    fs.writeFileSync(outPath, content);
    log.info(`Report written to ${outPath}`);
  } else {
    process.stdout.write(content);
    if (!content.endsWith('\n')) process.stdout.write('\n');
  }
}
