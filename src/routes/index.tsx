import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Rameshwari Financiers — Loan Tracker" },
      { name: "description", content: "Track customers, loans, repayments and dues." },
      { property: "og:title", content: "Rameshwari Financiers — Loan Tracker" },
      { property: "og:description", content: "Track customers, loans, repayments and dues." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  beforeLoad: () => {
    throw redirect({ to: "/dashboard" });
  },
});
