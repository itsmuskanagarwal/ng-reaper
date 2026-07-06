import { createReducer, on } from '@ngrx/store';
import { loadUsers } from './users.actions';

export const usersReducer = createReducer(
  { users: [] as string[], admins: [] as string[] },
  on(loadUsers, (state) => state),
);

export const abandonedReducer = createReducer({ ok: true });
