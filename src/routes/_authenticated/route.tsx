import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { isDeviceUnlocked } from "@/lib/device-ledger";

// Device records never enter SSR; this gate runs before the browser-only loader.
const checkDevice = createIsomorphicFn().server(() => {}).client(() => {
  if (!isDeviceUnlocked()) throw redirect({ to: "/unlock" });
});

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: () => checkDevice(),
  component: () => <Outlet />,
});
