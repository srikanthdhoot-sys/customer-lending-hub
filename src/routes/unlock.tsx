import { createFileRoute, redirect } from "@tanstack/react-router";

// Keep old bookmarks working without presenting a password screen.
export const Route = createFileRoute("/unlock")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard", replace: true });
  },
});
