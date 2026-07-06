import fs from 'node:fs';
import path from 'node:path';
import { CONFIG_DEFAULTS, type ReaperConfig } from './types.js';
import { ReaperError } from './util/logger.js';

const CONFIG_FILENAMES = ['.ngreaperrc', '.ngreaperrc.json', 'ngreaper.config.json'];

/** CLI-level overrides applied on top of file config. */
export interface ConfigOverrides {
  project?: string;
  ignore?: string[];
  entryPoints?: string[];
  treatTestsAsUsage?: boolean;
  report?: ReaperConfig['report'];
  output?: string;
  baselineFile?: string;
}

/**
 * Load configuration: defaults <- config file (if any) <- CLI overrides.
 * Config files are plain JSON; unknown keys are rejected so typos fail loudly.
 */
export function loadConfig(root: string, overrides: ConfigOverrides = {}): ReaperConfig {
  const fileConfig = readConfigFile(root);
  const merged: ReaperConfig = {
    root,
    ...CONFIG_DEFAULTS,
    ...fileConfig,
    ...definedOnly(overrides),
  };
  return merged;
}

const ALLOWED_KEYS = new Set([
  'project',
  'ignore',
  'entryPoints',
  'treatTestsAsUsage',
  'report',
  'output',
  'baselineFile',
]);

function readConfigFile(root: string): Partial<ReaperConfig> {
  for (const name of CONFIG_FILENAMES) {
    const filePath = path.join(root, name);
    if (!fs.existsSync(filePath)) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (error) {
      throw new ReaperError(
        `Could not parse ${name}: ${(error as Error).message}`,
        `${name} must be valid JSON.`,
      );
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new ReaperError(`${name} must contain a JSON object.`);
    }
    for (const key of Object.keys(parsed)) {
      if (!ALLOWED_KEYS.has(key)) {
        throw new ReaperError(
          `Unknown option "${key}" in ${name}.`,
          `Allowed options: ${[...ALLOWED_KEYS].join(', ')}.`,
        );
      }
    }
    validateShapes(parsed as Record<string, unknown>, name);
    return parsed as Partial<ReaperConfig>;
  }
  return {};
}

function validateShapes(config: Record<string, unknown>, fileName: string): void {
  const stringArrays = ['ignore', 'entryPoints'] as const;
  for (const key of stringArrays) {
    const value = config[key];
    if (
      value !== undefined &&
      (!Array.isArray(value) || value.some((v) => typeof v !== 'string'))
    ) {
      throw new ReaperError(`"${key}" in ${fileName} must be an array of strings.`);
    }
  }
  if (
    config.report !== undefined &&
    !['terminal', 'json', 'markdown', 'html'].includes(config.report as string)
  ) {
    throw new ReaperError(`"report" in ${fileName} must be one of terminal, json, markdown, html.`);
  }
}

function definedOnly<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, value]) => value !== undefined),
  ) as Partial<T>;
}
