import { NextResponse } from "next/server";
import { syncKaspiOrders } from "@/lib/integrations/kaspi/kaspi-orders-sync";
import { parseKaspiHistoryWindow } from "@/lib/integrations/kaspi/history";

export const maxDuration = 60;

export async function POST(request: Request) {
  const params = new URL(request.url).searchParams;
  const history = params.has("from") || params.has("to");
  const window = history ? parseKaspiHistoryWindow(params.get("from"), params.get("to")) : null;
  if (history && !window) {
    return NextResponse.json(
      { success: false, error: "Выберите период до 14 дней начиная с 1 января 2026 года" },
      { status: 400 },
    );
  }

  try {
    const result = await syncKaspiOrders(window ?? undefined);
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    console.error("Kaspi sync failed:", error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : "Ошибка синхронизации Kaspi" },
      { status: 500 },
    );
  }
}
