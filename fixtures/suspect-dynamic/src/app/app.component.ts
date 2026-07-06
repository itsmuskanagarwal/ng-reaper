import { Component, ViewContainerRef, inject } from '@angular/core';
import { lookupComponentName } from './registry';

@Component({
  selector: 'app-root',
  standalone: true,
  template: '<ng-container #host></ng-container>',
})
export class AppComponent {
  private readonly viewContainer = inject(ViewContainerRef);

  render(): void {
    const name = lookupComponentName('banner');
    console.log('would dynamically create', name, this.viewContainer);
  }
}
