import { Navigate, useLocation } from "react-router-dom";

import type { LegacyRoute } from "./legacyRoutes";

/** Replaces a removed admin URL with its new home, so Back does not return to it. */
export default function LegacyRedirect({ to }: { to: LegacyRoute["to"] }) {
  const { search } = useLocation();
  return <Navigate to={to(new URLSearchParams(search))} replace />;
}
