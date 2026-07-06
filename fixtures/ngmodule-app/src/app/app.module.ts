import { NgModule } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';
import { AppComponent } from './app.component';
import { UsedListComponent } from './used-list.component';
import { DeadCardComponent } from './dead-card.component';
import { HighlightDirective } from './highlight.directive';
import { DeadDirective } from './dead.directive';
import { CurrencyPrefixPipe } from './currency-prefix.pipe';

@NgModule({
  declarations: [
    AppComponent,
    UsedListComponent,
    DeadCardComponent,
    HighlightDirective,
    DeadDirective,
    CurrencyPrefixPipe,
  ],
  imports: [BrowserModule],
  bootstrap: [AppComponent],
})
export class AppModule {}
