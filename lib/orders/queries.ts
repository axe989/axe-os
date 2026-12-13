import { createSupabaseAdminClient } from "@/lib/supabase/server";
import type { DateRange } from "@/lib/dashboard/date-range";
import { IN_TRANSIT_PIPELINE_STATES, isOrderInTransit } from "./status";

const PAGE_SIZE = 500;

export async function readOrderPages<T>(
  query: (from: number, to: number) => PromiseLike<{
    data: T[] | null;
    error: { message: string } | null;
  }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await query(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

type OrderScope = Pick<DateRange, "from" | "to"> | "transit";

export function readKaspiOrders<Row>(
  columns: string,
  scope: OrderScope,
  filters: { code?: string; status?: string } = {},
) {
  const supabase = createSupabaseAdminClient();
  return readOrderPages<Row>((first, last) => {
    let query = supabase.from("sales_orders").select(columns).eq("sales_channel", "kaspi");
    if (scope === "transit") {
      query = query
        .in("status", IN_TRANSIT_PIPELINE_STATES)
        .not("courier_handover_at", "is", null);
    } else {
      query = query.gte("order_date", scope.from.toISOString())
        .lte("order_date", scope.to.toISOString());
    }
    if (filters.code) query = query.ilike("external_code", `%${filters.code}%`);
    if (filters.status) query = query.eq("external_status", filters.status);
    return query.order("order_date", { ascending: false })
      .order("id", { ascending: false })
      .range(first, last)
      .overrideTypes<Row[], { merge: false }>();
  });
}

export function isKaspiOrderInTransit(order: {
  status: string | null;
  external_status: string | null;
  courier_handover_at: string | null;
}) {
  return isOrderInTransit({
    kaspiState: order.status,
    kaspiDisposition: order.external_status,
    courierHandoverAt: order.courier_handover_at,
  });
}
