import { useQuery } from "@tanstack/react-query";
import { createContext, use, type ReactNode } from "react";
import type { Me } from "../../../contracts";
import { meQueryOptions } from "./queries";

const AuthContext = createContext<Me | null>(null);

/** Holds who is signed in and for which tenant. Children render only once that is known. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const me = useQuery(meQueryOptions);
  if (me.isPending) return <p className="status">Loading…</p>;
  if (me.isError) return <p className="status">You are not signed in.</p>;
  return <AuthContext value={me.data}>{children}</AuthContext>;
}

export function useAuth(): Me {
  const me = use(AuthContext);
  if (!me) throw new Error("useAuth must be used inside <AuthProvider>");
  return me;
}
