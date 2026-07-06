import { Pipe, PipeTransform } from '@angular/core';

@Pipe({ name: 'whisper', standalone: true })
export class WhisperPipe implements PipeTransform {
  transform(value: string): string {
    return value.toLowerCase();
  }
}
