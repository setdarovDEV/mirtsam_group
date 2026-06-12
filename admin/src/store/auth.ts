import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Admin } from "../api/types";

interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  me: Admin | null;
  setTokens: (access: string, refresh: string) => void;
  setMe: (me: Admin) => void;
  logout: () => void;
}

export const useAuth = create<AuthState>()(
  persist(
    (set) => ({
      accessToken: null,
      refreshToken: null,
      me: null,
      setTokens: (accessToken, refreshToken) => set({ accessToken, refreshToken }),
      setMe: (me) => set({ me }),
      logout: () => set({ accessToken: null, refreshToken: null, me: null }),
    }),
    { name: "signage-auth" }
  )
);
