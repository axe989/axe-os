import Link from "next/link";
import { Suspense } from "react";
import DateRangeFilter from "@/components/dashboard/DateRangeFilter";
import { formatDateInput, ordersHref, resolveDateRange, type DateRangeSearchParams } from "@/lib/dashboard/date-range";
import SyncKaspiButton from "./SyncKaspiButton";
import OrderFinanceEditor from "./OrderFinanceEditor";
import { isKaspiOrderInTransit, readKaspiOrders } from "@/lib/orders/queries";
import {
  ORDER_STATUS_LABELS,
  formatMoney,
  formatOrderDate,
  formatPercent,
  orderStatusLabel,
  parseOrderItems,
} from "@/lib/orders/format";

export const dynamic = "force-dynamic";

type OrderRow = {
  id: string;
  external_code: string | null;
  external_status: string | null;
  status: string | null;
  courier_handover_at: string | null;
  order_date: string;
  customer_name: string | null;
  sale_amount: number | string | null;
  delivery_type: string | null;
  items: unknown;
  purchased: boolean | null;
  supplier: string | null;
  purchase_price: number | string | null;
  logistics_cost: number | string | null;
  advertising_cost: number | string | null;
  profit: number | string | null;
  margin: number | string | null;
};

const ORDER_COLUMNS = "id, external_code, external_status, status, courier_handover_at, order_date, customer_name, sale_amount, delivery_type, items, purchased, supplier, purchase_price, logistics_cost, advertising_cost, profit, margin";
const PAGE_SIZE = 25;

type OrdersPageProps = {
  searchParams: Promise<DateRangeSearchParams & {
    filter?: string | string[];
    status?: string | string[];
    q?: string | string[];
    page?: string | string[];
  }>;
};

export default async function OrdersPage({ searchParams }: OrdersPageProps) {
  const params = await searchParams;
  const filter = typeof params.filter === "string" ? params.filter : "";
  const isTransitFilter = filter === "transit";
  const isNotPurchasedFilter = filter === "not_purchased";
  const isNegativeMarginFilter = filter === "negative_margin";
  const status = typeof params.status === "string" && Object.hasOwn(ORDER_STATUS_LABELS, params.status)
    ? params.status
    : "";
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 32) : "";
  const validQuery = /^\d*$/.test(query);
  const range = resolveDateRange(params);
  const viewRange = isTransitFilter ? null : range;
  const filters = {
    ...(filter ? { filter } : {}),
    ...(status ? { status } : {}),
    ...(query ? { q: query } : {}),
  };

  let orders: OrderRow[];
  try {
    orders = validQuery
      ? await readKaspiOrders<OrderRow>(ORDER_COLUMNS, isTransitFilter ? "transit" : range, { code: query, status })
      : [];

    if (isTransitFilter) orders = orders.filter(isKaspiOrderInTransit);
    if (isNotPurchasedFilter) {
      orders = orders.filter((order) => !order.purchased && order.external_status !== "CANCELLED");
    }
    if (isNegativeMarginFilter) {
      orders = orders.filter((order) => Number(order.profit ?? 0) < 0 && order.external_status !== "CANCELLED");
    }
  } catch (error) {
    return (
      <section className="orders-page" role="alert">
        <h1>Ошибка загрузки заказов</h1>
        <p>{error instanceof Error ? error.message : "Повторите загрузку"}</p>
      </section>
    );
  }

  const activeOrders = orders.filter(
    (order) => order.external_status !== "CANCELLED",
  );

  const totalOrders = orders.length;
  const pages = Math.max(1, Math.ceil(totalOrders / PAGE_SIZE));
  const requestedPage = typeof params.page === "string" ? Number(params.page) : 1;
  const page = Number.isSafeInteger(requestedPage) ? Math.max(1, Math.min(pages, requestedPage)) : 1;
  const first = (page - 1) * PAGE_SIZE;
  const pageOrders = orders.slice(first, first + PAGE_SIZE);
  const pageHref = (number: number) => ordersHref(viewRange, { ...filters, page: String(number) });

  const totalSales = activeOrders.reduce(
    (sum, order) => sum + Number(order.sale_amount ?? 0),
    0,
  );

  const totalProfit = activeOrders.reduce(
    (sum, order) => sum + Number(order.profit ?? 0),
    0,
  );

  const pendingPurchase = activeOrders.filter(
    (order) => !order.purchased,
  ).length;

  const cancelled = orders.filter(
    (order) => order.external_status === "CANCELLED",
  ).length;

  return (
    <main className="orders-page">
      <div className="orders-shell">
        {!isTransitFilter && (
          <Suspense>
            <DateRangeFilter />
          </Suspense>
        )}
        <section className="metrics orders-metrics">
          <article className="metric-card">
            <span>Заказы</span>
            <strong>{totalOrders}</strong>
          </article>

          <article className="metric-card">
            <span>{isTransitFilter ? "Сумма в пути" : "Оборот без отмен"}</span>
            <strong>{formatMoney(totalSales)}</strong>
          </article>

          <article className="metric-card">
            <span>Расчётная прибыль</span>
            <strong>{formatMoney(totalProfit)}</strong>
          </article>

          <article className="metric-card">
            <span>Нужно закупить</span>
            <strong>{pendingPurchase}</strong>
          </article>

          <article className="metric-card">
            <span>Отмены</span>
            <strong>{cancelled}</strong>
          </article>
        </section>

        <section className="table-card">
          <div className="table-heading">
            <div>
              <h2>
                {isTransitFilter ? "Заказы в пути"
                  : isNotPurchasedFilter ? "Не закуплено"
                  : isNegativeMarginFilter ? "Отрицательная прибыль"
                  : "Лента заказов"}
              </h2>
              <p>
                {isTransitFilter
                  ? "Переданы курьеру и находятся в доставке по данным последней синхронизации"
                  : "Заказы Kaspi по дате оформления"}
              </p>
            </div>

            <div className="table-actions">
              <SyncKaspiButton />

              {filter || status || query ? (
                <Link href={ordersHref(viewRange)} className="api-link">
                  Сбросить фильтр
                </Link>
              ) : null}

              <Link href={`/api/orders?from=${formatDateInput(range.from)}&to=${formatDateInput(range.to)}`} className="api-link">
                Открыть JSON
              </Link>
            </div>
          </div>

          <form action="/orders" className="flex flex-wrap items-end gap-3 px-4 py-3 text-sm">
            {filter && <input type="hidden" name="filter" value={filter} />}
            {viewRange && <>
              <input type="hidden" name="from" value={formatDateInput(range.from)} />
              <input type="hidden" name="to" value={formatDateInput(range.to)} />
            </>}
            <label className="grid gap-1">
              Номер заказа
              <input name="q" defaultValue={query} inputMode="numeric" pattern="[0-9]{1,32}" maxLength={32} className="rounded-lg border border-slate-200 px-3 py-2" />
            </label>
            <label className="grid gap-1">
              Статус
              <select name="status" defaultValue={status} className="rounded-lg border border-slate-200 px-3 py-2">
                <option value="">Все статусы</option>
                {Object.entries(ORDER_STATUS_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            <button type="submit" className="api-link">Показать</button>
          </form>

          <div className="orders-list">
            {pageOrders.map((order) => {
              const items = parseOrderItems(order.items);
              const profit = Number(order.profit ?? 0);
              const isCancelled =
                order.external_status === "CANCELLED";

              return (
                <article
                  key={order.id}
                  className={
                    isCancelled
                      ? "order-card order-card-cancelled"
                      : "order-card"
                  }
                >
                  <div className="order-summary">
                    <div className="order-main">
                      <div className="order-number-row">
                        <strong className="order-number">
                          № {order.external_code ?? "—"}
                        </strong>

                        <span
                          className={
                            isCancelled
                              ? "status status-cancelled"
                              : order.external_status === "COMPLETED"
                                ? "status status-completed"
                                : "status status-active"
                          }
                        >
                          {orderStatusLabel(order.external_status)}
                        </span>
                      </div>

                      <div className="order-meta">
                        <span>{formatOrderDate(order.order_date)}</span>

                        <span>
                          {order.customer_name ??
                            "Клиент не указан"}
                        </span>

                        <span>
                          {order.delivery_type ??
                            "Тип доставки не указан"}
                        </span>
                      </div>

                      {items.length > 0 ? (
                        <div className="order-items">
                          {items.map((item, index) => (
                            <div key={`${order.id}-${index}`}>
                              {item.name ??
                                item.productName ??
                                "Товар"}
                              {" × "}
                              {item.quantity ?? item.count ?? 1}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="order-items-empty">
                          Состав заказа пока не загружен из Kaspi
                        </div>
                      )}
                    </div>

                    <div className="order-financial-summary">
                      <div>
                        <span>Продажа</span>
                        <strong>
                          {formatMoney(order.sale_amount)}
                        </strong>
                      </div>

                      <div>
                        <span>Прибыль</span>
                        <strong
                          className={
                            profit < 0
                              ? "profit-negative"
                              : "profit-positive"
                          }
                        >
                          {formatMoney(profit)}
                        </strong>
                      </div>

                      <div>
                        <span>Маржа</span>
                        <strong>
                          {formatPercent(order.margin)}%
                        </strong>
                      </div>
                    </div>
                  </div>

                  {!isCancelled ? (
                    <OrderFinanceEditor
                      orderId={order.id}
                      purchased={Boolean(order.purchased)}
                      supplier={order.supplier}
                      purchasePrice={order.purchase_price}
                      logisticsCost={order.logistics_cost}
                      advertisingCost={order.advertising_cost}
                    />
                  ) : (
                    <div className="cancelled-note">
                      Финансовое редактирование отменённого заказа
                      отключено
                    </div>
                  )}
                </article>
              );
            })}

            {orders.length === 0 ? (
              <div className="empty-orders">
                {validQuery ? "Заказы по этим условиям не найдены" : "Введите номер заказа цифрами"}
              </div>
            ) : null}
          </div>
          {totalOrders > 0 && (
            <nav aria-label="Страницы заказов" className="flex flex-wrap items-center gap-3 px-4 py-4 text-sm">
              {page > 1 && <Link href={pageHref(page - 1)} className="api-link" prefetch={false}>Назад</Link>}
              <span>Показано {first + 1}–{first + pageOrders.length} из {totalOrders}</span>
              {page < pages && <Link href={pageHref(page + 1)} className="api-link" prefetch={false}>Далее</Link>}
            </nav>
          )}
        </section>
      </div>
    </main>
  );
}