import { Component } from '@angular/core';

@Component({
  selector: 'app-dead',
  standalone: true,
  template: '<p>nobody renders me</p>',
})
export class DeadComponent {
  answer = 42;
}
