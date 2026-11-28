import { createContext } from 'react';
import type { User } from '../types/models';

export interface AuthContextType {
  isAuthenticated: boolean;
  // true while we do not yet know whether there is a valid session
  // (checking the cookie via /auth/csrf at app startup). Protected routes
  // use this so as not to kick the user to /login by mistake during that
  // fraction of a second.
  isAuthLoading: boolean;
  user: User | null;
  isLoadingUser: boolean;
  login: (csrfToken: string) => void;
  logout: () => Promise<void>;
  updateUser: (user: User) => void;
  refreshUser: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);
