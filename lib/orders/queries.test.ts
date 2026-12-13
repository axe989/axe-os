import { describe, expect, it, vi } from "vitest";
import { readOrderPages } from "./queries";

vi.mock("@/lib/supabase/server", () => ({ createSupabaseAdminClient: vi.fn() }));

describe("reading a full period of orders", () => {
  it("reads all pages past the Supabase result cap", async () => {
    const orders = Array.from({ length: 1503 }, (_, id) => ({ id }));
    const query = vi.fn(async (first: number, last: number) => ({
      data: orders.slice(first, last + 1),
      error: null,
    }));

    await expect(readOrderPages(query)).resolves.toEqual(orders);
    expect(query.mock.calls).toEqual([[0, 499], [500, 999], [1000, 1499], [1500, 1999]]);
  });

  it("rejects a partial result if a later page fails", async () => {
    await expect(readOrderPages(async (first) => first === 0
      ? { data: Array(500).fill({ id: 1 }), error: null }
      : { data: null, error: { message: "Unavailable" } })).rejects.toThrow("Unavailable");
  });
});
