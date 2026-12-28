import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { gateSession, ownerId, passwordMatches, requireUnlocked } from "./gate.server";

export const isUnlocked = createServerFn({ method: "GET" }).handler(async () => {
  const s = await gateSession();
  return { unlocked: !!s.data.unlocked };
});

export const unlockApp = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ password: z.string().max(200) }).parse(d))
  .handler(async ({ data }) => {
    const expected = process.env["SITE_PASSWORD"];
    if (!expected) throw new Error("Password is not set");
    if (!passwordMatches(data.password, expected)) return { ok: false as const };
    const s = await gateSession();
    await s.update({ unlocked: true });
    return { ok: true as const };
  });

export const lockApp = createServerFn({ method: "POST" }).handler(async () => {
  const s = await gateSession();
  await s.clear();
  return { ok: true as const };
});

export const getLedger = createServerFn({ method: "GET" }).handler(async () => {
  await requireUnlocked();
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const [c, l, r] = await Promise.all([
    db.from("customers").select("*").order("name"),
    db.from("loans").select("*").order("created_at", { ascending: false }),
    db.from("repayments").select("*").order("paid_on", { ascending: false }),
  ]);
  if (c.error || l.error || r.error) throw new Error("Could not load your records");
  return { customers: c.data, loans: l.data, repayments: r.data };
});

const opt = z
  .string()
  .trim()
  .max(300)
  .optional()
  .transform((v) => v || null);

export const addCustomer = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ name: z.string().trim().min(1).max(200), phone: opt, address: opt }).parse(d),
  )
  .handler(async ({ data }) => {
    await requireUnlocked();
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const { error } = await db.from("customers").insert({ ...data, owner_id: await ownerId() });
    if (error) throw new Error("Save failed");
    return { ok: true };
  });

export const addLoan = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        customer_id: z.string().uuid(),
        principal: z.number().positive(),
        annual_rate: z.number().min(0),
        months: z.number().int().positive(),
        start_date: z.string().min(8),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    await requireUnlocked();
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const { error } = await db.from("loans").insert({ ...data, owner_id: await ownerId() });
    if (error) throw new Error("Save failed");
    return { ok: true };
  });

export const addRepayment = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        loan_id: z.string().uuid(),
        amount: z.number().positive(),
        paid_on: z.string().min(8),
        note: opt,
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    await requireUnlocked();
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const { error } = await db.from("repayments").insert({ ...data, owner_id: await ownerId() });
    if (error) throw new Error("Save failed");
    return { ok: true };
  });
