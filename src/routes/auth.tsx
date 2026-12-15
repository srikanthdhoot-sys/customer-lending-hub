import { createFileRoute, redirect } from "@tanstack/react-router";

// Old sign-in address; the app now opens the device ledger directly.
export const Route = createFileRoute("/auth")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard", replace: true });
  },
});
