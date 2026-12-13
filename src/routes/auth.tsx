import { createFileRoute, redirect } from "@tanstack/react-router";

// Old sign-in address; the app now opens with one shared password.
export const Route = createFileRoute("/auth")({
  beforeLoad: () => {
    throw redirect({ to: "/unlock", replace: true });
  },
});
