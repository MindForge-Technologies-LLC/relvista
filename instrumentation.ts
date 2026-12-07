import type { Instrumentation } from "next";
import { operationalError } from "@/lib/operational-error";
export const onRequestError: Instrumentation.onRequestError = (
  error,
  request,
  context,
) => {
  // routePath is the route template, unlike request.path which can contain
  // an invitation/OAuth token, record ID or arbitrary search parameters.
  operationalError("request_error", error, {
    route: context.routePath,
    method: request.method,
    kind: context.routeType,
  });
};
