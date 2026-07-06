import { Store } from '@ngrx/store';
import { provideEffects } from '@ngrx/effects';
import { loadUsers } from './state/users.actions';
import { selectUsers } from './state/users.selectors';
import { usersReducer } from './state/users.reducer';
import { UsersEffects } from './state/users.effects';

declare function bootstrapApplication(config: unknown): void;
declare const store: Store;

bootstrapApplication({ providers: [provideEffects(UsersEffects), { users: usersReducer }] });
store.dispatch(loadUsers());
store.select(selectUsers);
