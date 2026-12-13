import { isKaspiOrderInTransit, readKaspiOrders } from "@/lib/orders/queries";
import { DAY_MS, formatDateInput, parseAlmatyDate, type DateRange } from "./date-range";

export type DashboardOrder = {
  id: string;
  external_code: string | null;
  // Kaspi's `attributes.status` disposition (ACCEPTED_BY_MERCHANT,
  // COMPLETED, CANCELLED, CANCELLING, RETURNED, ...). See lib/orders/status.ts.
  external_status: string | null;
  // Kaspi's `attributes.state` pipeline bucket (NEW, DELIVERY,
  // KASPI_DELIVERY, PICKUP, ARCHIVE, ...). NOT the same axis as
  // external_status above — see lib/orders/status.ts.
  status: string | null;
  // `sales_orders.courier_handover_at` — actual courier handoff
  // timestamp, distinct from any planned/scheduled date. See
  // lib/orders/status.ts.
  courier_handover_at: string | null;
  order_date: string;
  customer_name: string | null;
  sale_amount: number | string | null;
  delivery_type: string | null;
  items: unknown;
  purchased: boolean | null;
  profit: number | string | null;
  purchase_price: number | string | null;
  margin: number | string | null;
};

// "Поступившие" — order fully fulfilled and settled. Used to keep the
// average check from being skewed by orders still in transit or cancelled.
const RECEIVED_STATUS = "COMPLETED";

const CANCELLED_STATUS = "CANCELLED";

const RECENT_ORDERS_LIMIT = 8;
// How many rows the Attention widget renders per group before it needs
// a "show all" link. totalCount below is always the true count and must
// never be replaced by this display cap.
const ATTENTION_DISPLAY_LIMIT = 8;
const DASHBOARD_COLUMNS = "id, external_code, external_status, status, courier_handover_at, order_date, customer_name, sale_amount, delivery_type, items, purchased, profit, purchase_price, margin";
const TRANSIT_COLUMNS = "status, external_status, courier_handover_at, sale_amount";

export type OrderMonth = {
  key: string;
  from: Date;
  to: Date;
  count: number;
  completed: number;
  cancelled: number;
  returned: number;
  completedAmount: number;
};

function summarizeMonths(orders: DashboardOrder[], range: DateRange) {
  const months = new Map<string, OrderMonth>();

  for (const order of orders) {
    const key = formatDateInput(new Date(order.order_date)).slice(0, 7);
    let month = months.get(key);
    if (!month) {
      const firstDay = parseAlmatyDate(key + "-01")!;
      const nextMonth = new Date(firstDay.getTime() + 32 * DAY_MS);
      const lastMoment = parseAlmatyDate(formatDateInput(nextMonth).slice(0, 7) + "-01")!.getTime() - 1;
      month = {
        key,
        from: firstDay > range.from ? firstDay : range.from,
        to: new Date(Math.min(lastMoment, range.to.getTime())),
        count: 0, completed: 0, cancelled: 0, returned: 0, completedAmount: 0,
      };
      months.set(key, month);
    }

    month.count += 1;
    if (order.external_status === RECEIVED_STATUS) {
      month.completed += 1;
      month.completedAmount += Number(order.sale_amount ?? 0);
    }
    if (order.external_status === CANCELLED_STATUS) month.cancelled += 1;
    if (order.external_status === "RETURNED") month.returned += 1;
  }

  return [...months.values()];
}

export type AttentionGroup = {
  totalCount: number;
  items: DashboardOrder[];
};

export type DashboardData = {
  revenue: number;
  orderCount: number;
  profit: number;
  margin: number;
  withPurchasePriceCount: number;
  pendingPurchaseCount: number;
  receivedCount: number;
  averageReceivedCheck: number;
  recentOrders: DashboardOrder[];
  months: OrderMonth[];
  attention: {
    notPurchased: AttentionGroup;
    negativeMargin: AttentionGroup;
  };
};

export type DashboardResult =
  | { data: DashboardData; error?: undefined }
  | { data?: undefined; error: string };

type TransitRow = Pick<DashboardOrder, "status" | "external_status" | "courier_handover_at" | "sale_amount">;

export async function getTransitTotals() {
  const orders = (await readKaspiOrders<TransitRow>(TRANSIT_COLUMNS, "transit")).filter(isKaspiOrderInTransit);
  return {
    count: orders.length,
    amount: orders.reduce((sum, order) => sum + Number(order.sale_amount ?? 0), 0),
  };
}

export async function getDashboardData(
  range: DateRange,
): Promise<DashboardResult> {
  let orders: DashboardOrder[];

  try {
    orders = await readKaspiOrders<DashboardOrder>(DASHBOARD_COLUMNS, range);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Ошибка загрузки заказов" };
  }

  const activeOrders = orders.filter(
    (order) => order.external_status !== CANCELLED_STATUS,
  );

  const revenue = activeOrders.reduce(
    (sum, order) => sum + Number(order.sale_amount ?? 0),
    0,
  );

  const profit = activeOrders.reduce(
    (sum, order) => sum + Number(order.profit ?? 0),
    0,
  );

  const margin = revenue > 0 ? (profit / revenue) * 100 : 0;

  const pendingPurchaseOrders = activeOrders.filter(
    (order) => !order.purchased,
  );

  const receivedOrders = orders.filter(
    (order) => order.external_status === RECEIVED_STATUS,
  );

  const receivedRevenue = receivedOrders.reduce(
    (sum, order) => sum + Number(order.sale_amount ?? 0),
    0,
  );

  const averageReceivedCheck =
    receivedOrders.length > 0 ? receivedRevenue / receivedOrders.length : 0;

  const negativeMarginOrders = activeOrders.filter(
    (order) => Number(order.profit ?? 0) < 0,
  );

  return {
    data: {
      revenue,
      orderCount: orders.length,
      profit,
      margin,
      withPurchasePriceCount: activeOrders.filter((order) => Number(order.purchase_price ?? 0) > 0).length,
      pendingPurchaseCount: pendingPurchaseOrders.length,
      receivedCount: receivedOrders.length,
      averageReceivedCheck,
      recentOrders: orders.slice(0, RECENT_ORDERS_LIMIT),
      months: summarizeMonths(orders, range),
      attention: {
        notPurchased: {
          totalCount: pendingPurchaseOrders.length,
          items: pendingPurchaseOrders.slice(0, ATTENTION_DISPLAY_LIMIT),
        },
        negativeMargin: {
          totalCount: negativeMarginOrders.length,
          items: negativeMarginOrders.slice(0, ATTENTION_DISPLAY_LIMIT),
        },
      },
    },
  };
}
