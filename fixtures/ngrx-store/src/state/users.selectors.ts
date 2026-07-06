import { createFeatureSelector, createSelector } from '@ngrx/store';

interface UsersState {
  users: string[];
  admins: string[];
}

const selectUsersState = createFeatureSelector<UsersState>('users');

export const selectUsers = createSelector(selectUsersState, (state) => state.users);

export const selectAdmins = createSelector(selectUsersState, (state) => state.admins);
