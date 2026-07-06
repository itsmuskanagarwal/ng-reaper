import { createAction, props } from '@ngrx/store';

export const loadUsers = createAction('[Users] Load');

export const purgeUsers = createAction('[Users] Purge', props<{ hard: boolean }>());
