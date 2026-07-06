import { Pipe, PipeTransform } from '@angular/core';

@Pipe({ name: 'currencyPrefix' })
export class CurrencyPrefixPipe implements PipeTransform {
  transform(value: number): string {
    return `$${value}`;
  }
}
