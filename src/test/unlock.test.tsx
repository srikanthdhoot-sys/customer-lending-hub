import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ unlock: vi.fn(), navigate: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: { component: () => unknown }) => ({ options }),
  useRouter: () => ({ navigate: mocks.navigate }),
}));
vi.mock("@/lib/device-ledger", () => ({ unlockApp: mocks.unlock, hasDeviceLedger: () => Promise.resolve(true), setupDevice: vi.fn() }));
import { Route } from "@/routes/unlock";

describe("Unlock recovery", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(cleanup);

  async function submit() {
    const Component = Route.options.component;
    if (!Component) throw new Error("Unlock component is missing");
    render(<Component />);
    await waitFor(() => expect(screen.getByRole("button", { name: /^Open$/ })).toBeEnabled());
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "test-only-password" } });
    fireEvent.click(screen.getByRole("button", { name: /^Open$/ }));
  }

  it("allows another attempt when the unlock connection fails", async () => {
    mocks.unlock.mockRejectedValue(new Error("Connection unavailable"));
    await submit();
    await waitFor(() => expect(screen.getByRole("button", { name: /^Open$/ })).toBeEnabled());
    expect(mocks.navigate).not.toHaveBeenCalled();
    mocks.unlock.mockResolvedValue({ ok: true });
    fireEvent.click(screen.getByRole("button", { name: /^Open$/ }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith({ to: "/dashboard" }));
  });

  it("releases the busy state if loading after unlocking fails", async () => {
    mocks.unlock.mockResolvedValue({ ok: true });
    mocks.navigate.mockRejectedValue(new Error("Could not load your records"));
    await submit();
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole("button", { name: /^Open$/ })).toBeEnabled());
  });
});