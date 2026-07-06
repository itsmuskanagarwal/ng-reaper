const NAMES: Record<string, string> = {
  banner: 'BannerComponent',
  hero: 'app-selector-suspect',
};

export function lookupComponentName(key: string): string {
  return NAMES[key] ?? '';
}
