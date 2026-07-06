import { Component, inject } from '@angular/core';
import { UsedWidgetComponent } from './used-widget.component';
import { ShoutPipe } from './shout.pipe';
import { UsedService } from './used.service';
import { usedHelper } from './util/helpers';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [UsedWidgetComponent, ShoutPipe],
  template: `
    <h1>{{ title | shout }}</h1>
    @if (ready) {
      <app-used-widget />
    }
  `,
})
export class AppComponent {
  private readonly api = inject(UsedService);
  title = usedHelper('reaper');
  ready = true;
}
