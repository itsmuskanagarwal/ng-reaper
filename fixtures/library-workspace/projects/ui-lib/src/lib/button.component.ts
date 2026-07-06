import { Component } from '@angular/core';
import { classNames } from './class-names';

@Component({
  selector: 'ui-button',
  standalone: true,
  template: '<button [class]="classes"><ng-content /></button>',
})
export class ButtonComponent {
  classes = classNames('ui-button');
}
