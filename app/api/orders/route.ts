import { NextResponse } from "next/server";
import { resolveDateRange } from "@/lib/dashboard/date-range";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

const PAGE_SIZE = 100;

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const page = Number(params.get("page") ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100_000) {
    return NextResponse.json({ success: false, error: "Некорректный номер страницы" }, { status: 400 });
  }
  try {
    const supabase = createSupabaseAdminClient();

    let query = supabase
      .from("sales_orders")
      .select(
        `
          id,
          external_code,
          external_status,
          order_date,
          customer_name,
          sale_amount,
          delivery_type,
          synced_at
        `,
        { count: "exact" },
      )
      .eq("sales_channel", "kaspi");
    if (params.has("from") || params.has("to")) {
      const range = resolveDateRange({
        from: params.get("from") ?? undefined,
        to: params.get("to") ?? undefined,
      });
      query = query.gte("order_date", range.from.toISOString())
        .lte("order_date", range.to.toISOString());
    }
    const offset = (page - 1) * PAGE_SIZE;
    const { data, error, count } = await query.order("order_date", { ascending: false })
      .order("id", { ascending: false }).range(offset, offset + PAGE_SIZE - 1);

    if (error) {
      throw new Error(error.message);
    }

    return NextResponse.json({
      success: true,
      count: count ?? data?.length ?? 0,
      orders: data ?? [],
      page,
      pageSize: PAGE_SIZE,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Неизвестная ошибка";

    return NextResponse.json(
      {
        success: false,
        error: message,
      },
      { status: 500 },
    );
  }
}
