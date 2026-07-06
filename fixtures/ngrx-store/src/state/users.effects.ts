import { Injectable } from '@angular/core';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { loadUsers } from './users.actions';

@Injectable()
export class UsersEffects {
  load$ = createEffect(() => this.actions$.pipe(ofType(loadUsers)));

  constructor(private readonly actions$: Actions) {}
}
