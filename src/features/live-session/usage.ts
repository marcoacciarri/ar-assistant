import { queryOptions } from "@tanstack/react-query";
import { usageSchema } from "../../../contracts";
import { api } from "../../shared/lib/api";

/** How much of today's AI allowance this account has used. Always asked afresh: it changes while the person talks. */
export const usageQueryOptions = (tenantId: string) =>
  queryOptions({
    queryKey: [tenantId, "usage"],
    queryFn: () => api("/usage", usageSchema),
    staleTime: 0,
    meta: { persist: false },
  });
