import Link from "next/link";
import { Suspense } from "react";
import {
  AlertCircle,
  DollarSign,
  PackageX,
  Receipt,
  ShoppingBag,
  TrendingUp,
  Truck,
} from "lucide-react";
import KpiCard from "@/components/dashboard/KpiCard";
import QuickActions from "@/components/dashboard/QuickActions";
import RecentOrders from "@/components/dashboard/RecentOrders";
import AttentionWidget from "@/components/dashboard/AttentionWidget";
import DateRangeFilter from "@/components/dashboard/DateRangeFilter";
import OrderHistory from "@/components/dashboard/OrderHistory";
import SyncKaspiButton from "../orders/SyncKaspiButton";
import { ordersHref, resolveDateRange, type DateRangeSearchParams } from "@/lib/dashboard/date-range";
import { kaspiHistoryStart } from "@/lib/integrations/kaspi/history";
import { getDashboardData, getTransitTotals } from "@/lib/dashboard/queries";
import { formatMoney, formatPercent } from "@/lib/orders/format";

export const dynamic = "force-dynamic";

type DashboardPageProps = {
  searchParams: Promise<DateRangeSearchParams & { historyFrom?: string | string[] }>;
};

function DateRangeBar() {
  return (
    <Suspense
      fallback={
        <div className="h-[60px] rounded-2xl border border-slate-200 bg-white" />
      }
    >
      <DateRangeFilter />
    </Suspense>
  );
}

export default async function DashboardPage({
  searchParams,
}: DashboardPageProps) {
  const params = await searchParams;
  const range = resolveDateRange(params);
  const [result, transit] = await Promise.all([
    getDashboardData(range),
    getTransitTotals().catch(() => null),
  ]);
  const data = result.data;

  return (
    <div className="mx-auto w-full max-w-screen-2xl min-w-0 space-y-6 px-4 py-4 sm:px-6 sm:py-6 lg:px-8 lg:py-8">
      <section className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <KpiCard
          label="Заказы в пути"
          value={transit ? String(transit.count) : "—"}
          helper={transit
            ? `На сумму ${formatMoney(transit.amount)} · по последней синхронизации`
            : "Не удалось загрузить данные о доставке"}
          icon={Truck}
          href="/orders?filter=transit"
        />
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">Заказы Kaspi</h2>
            <Link href="/analytics?year=2026" className="text-sm font-medium text-blue-700 hover:underline">
              Аналитика по товарам и брендам
            </Link>
          </div>
          <SyncKaspiButton showHistory historyFrom={kaspiHistoryStart(params.historyFrom)} />
        </div>
      </section>

      <DateRangeBar />

      {!data ? (
        <div role="alert" className="flex items-center gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-red-700">
          <AlertCircle size={20} className="shrink-0" />
          <p className="text-sm">Не удалось загрузить заказы за выбранный период. {result.error}</p>
        </div>
      ) : (
        <div className="space-y-6">
          <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            <KpiCard
              label="Оборот"
              value={formatMoney(data.revenue)}
              helper="Без учёта отменённых заказов"
              icon={DollarSign}
              tone="positive"
            />

            <KpiCard
              label="Заказы"
              value={String(data.orderCount)}
              helper={`${data.receivedCount} завершено`}
              icon={ShoppingBag}
              href={ordersHref(range)}
            />

            <KpiCard
              label="Расчётная прибыль"
              value={formatMoney(data.profit)}
              helper={`Маржа ${formatPercent(data.margin)}% · с закупочной ценой ${data.withPurchasePriceCount} заказов`}
              icon={TrendingUp}
              tone={data.profit < 0 ? "negative" : "positive"}
            />

            <KpiCard
              label="Средний чек"
              value={
                data.receivedCount > 0
                  ? formatMoney(data.averageReceivedCheck)
                  : "—"
              }
              helper={`${data.receivedCount} поступивших заказов`}
              icon={Receipt}
            />

            <KpiCard
              label="Не закуплено"
              value={String(data.pendingPurchaseCount)}
              helper="Требуется поставщик и закупочная цена"
              icon={PackageX}
              tone={data.pendingPurchaseCount > 0 ? "warning" : "positive"}
              href={ordersHref(range, { filter: "not_purchased" })}
            />
          </section>

          <OrderHistory months={data.months} />

          <section className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(320px,1fr)]">
            <div className="min-w-0 space-y-6">
              <QuickActions />
              <RecentOrders orders={data.recentOrders} ordersHref={ordersHref(range)} />
            </div>

            <div className="min-w-0">
              <AttentionWidget
                notPurchased={data.attention.notPurchased}
                negativeMargin={data.attention.negativeMargin}
                notPurchasedHref={ordersHref(range, { filter: "not_purchased" })}
                negativeMarginHref={ordersHref(range, { filter: "negative_margin" })}
              />
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
