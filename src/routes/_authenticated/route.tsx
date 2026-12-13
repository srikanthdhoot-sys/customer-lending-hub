import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { isUnlocked } from "@/lib/ledger.functions";

export const Route = createFileRoute("/_authenticated")({
  beforeLoad: async () => {
    const { unlocked } = await isUnlocked();
    if (!unlocked) throw redirect({ to: "/unlock" });
  },
  component: () => <Outlet />,
});
