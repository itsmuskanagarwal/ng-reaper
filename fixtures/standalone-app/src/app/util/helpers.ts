export function usedHelper(name: string): string {
  return `ng-${name}`;
}

export function deadHelper(): number {
  return -1;
}

export interface DeadModel {
  id: number;
}
