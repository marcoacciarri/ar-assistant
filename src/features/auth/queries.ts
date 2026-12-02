import { queryOptions } from "@tanstack/react-query";
import { meSchema } from "../../../contracts";
import { api } from "../../shared/lib/api";

export const meQueryOptions = queryOptions({
  queryKey: ["me"],
  queryFn: () => api("/me", meSchema),
  staleTime: 5 * 60_000,
  retry: false,
});
