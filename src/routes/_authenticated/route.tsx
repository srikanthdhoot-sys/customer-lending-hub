import { createFileRoute, Outlet } from "@tanstack/react-router";

// Device records load only in the browser. No login is required.
export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  component: () => <Outlet />,
});
