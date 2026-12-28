import { describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ redirect: vi.fn((options: unknown) => options) }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: { beforeLoad: () => unknown }) => ({ options }),
  redirect: mocks.redirect,
}));
import { Route } from "@/routes/unlock";

describe("Old password address", () => {
  it("opens the dashboard directly without login", () => {
    expect(() =>
      Route.options.beforeLoad?.(
        {} as NonNullable<Parameters<NonNullable<typeof Route.options.beforeLoad>>[0]>,
      ),
    ).toThrow();
    expect(mocks.redirect).toHaveBeenCalledWith({ to: "/dashboard", replace: true });
  });
});
