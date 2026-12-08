import { createAuthClient } from "@neon/auth";
import { BetterAuthReactAdapter } from "@neon/auth/react/adapters";

const configured = import.meta.env.VITE_NEON_AUTH_URL || "/neon-auth";
const url = /^https?:\/\//.test(configured)
  ? configured.replace(/\/+$/, "")
  : new URL(configured, window.location.origin).toString().replace(/\/+$/, "");

export const authBaseUrl = url;
export const authClient = createAuthClient(url, { adapter: BetterAuthReactAdapter() });

export type AuthSession = ReturnType<typeof authClient.useSession>;
