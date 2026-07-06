#!/usr/bin/env node
/**
 * Synthetic-workspace benchmark for ng-reaper.
 *
 * Generates an Angular-style workspace with N feature slices (component +
 * external template + service + pipe each, ~15% intentionally dead), then
 * times a full analysis. Usage:
 *
 *   node scripts/benchmark.mjs [featureCount=500]
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const featureCount = Number.parseInt(process.argv[2] ?? '500', 10);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ng-reaper-bench-'));

function write(rel, content) {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}

write(
  'angular.json',
  JSON.stringify({
    version: 1,
    projects: {
      bench: {
        root: '',
        sourceRoot: 'src',
        projectType: 'application',
        architect: { build: { options: { browser: 'src/main.ts', tsConfig: 'tsconfig.json' } } },
      },
    },
  }),
);
write(
  'tsconfig.json',
  JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'Bundler',
      strict: true,
      experimentalDecorators: true,
      skipLibCheck: true,
      noEmit: true,
    },
    include: ['src/**/*.ts'],
  }),
);

const aliveImports = [];
const aliveTags = [];
for (let i = 0; i < featureCount; i++) {
  const dead = i % 7 === 0; // ~15% dead
  const name = `Feature${i}`;
  write(
    `src/app/f${i}/f${i}.component.ts`,
    `import { Component, inject } from '@angular/core';
import { ${name}Service } from './f${i}.service';

@Component({ selector: 'app-f${i}', standalone: true, templateUrl: './f${i}.component.html' })
export class ${name}Component {
  private readonly service = inject(${name}Service);
  rows = this.service.load();
}
`,
  );
  write(
    `src/app/f${i}/f${i}.component.html`,
    `<section>\n  <h2>{{ 'f${i}' | f${i}Format }}</h2>\n  <p *ngFor="let r of rows">{{ r }}</p>\n</section>\n`,
  );
  write(
    `src/app/f${i}/f${i}.service.ts`,
    `import { Injectable } from '@angular/core';

@Injectable()
export class ${name}Service {
  load(): string[] {
    return ['${name}'];
  }
}
`,
  );
  write(
    `src/app/f${i}/f${i}.pipe.ts`,
    `import { Pipe, PipeTransform } from '@angular/core';

@Pipe({ name: 'f${i}Format', standalone: true })
export class ${name}Pipe implements PipeTransform {
  transform(value: string): string {
    return value.trim();
  }
}
`,
  );
  if (!dead) {
    aliveImports.push(`import { ${name}Component } from './app/f${i}/f${i}.component';`);
    aliveTags.push(`${name}Component`);
  }
}

write(
  'src/main.ts',
  `${aliveImports.join('\n')}
export const ROOTS = [${aliveTags.join(', ')}];
ROOTS.forEach((c) => console.log(c.name));
`,
);

const files = featureCount * 3 + 1;
const loc = execFileSync('bash', ['-c', `find ${root}/src -name '*.ts' -exec cat {} + | wc -l`])
  .toString()
  .trim();

console.log(`workspace: ${featureCount} feature slices, ${files} TS files, ${loc} TS LOC`);
const start = performance.now();
const out = execFileSync(process.execPath, [path.join(repoRoot, 'dist/cli.js'), root, '--report', 'json'], {
  maxBuffer: 1024 * 1024 * 256,
}).toString();
const elapsed = Math.round(performance.now() - start);
const report = JSON.parse(out);
console.log(
  `analyzed ${report.totals.symbolsScanned} symbols / ${report.totals.filesScanned} files in ${report.totals.durationMs} ms (process total ${elapsed} ms)`,
);
console.log(
  `found ${report.totals.deadSymbols} dead (${report.totals.safe} SAFE, ${report.totals.likely} LIKELY, ${report.totals.suspect} SUSPECT)`,
);
const rssMb = Math.round(process.memoryUsage().rss / 1024 / 1024);
console.log(`bench-harness RSS ${rssMb} MB (analyzer runs in child process)`);
fs.rmSync(root, { recursive: true, force: true });
