import { Component, Input } from '@angular/core';

@Component({
  selector: 'app-used-list',
  template: '<ul><li *ngFor="let item of items">{{ item }}</li></ul>',
})
export class UsedListComponent {
  @Input() items: string[] = [];
}
