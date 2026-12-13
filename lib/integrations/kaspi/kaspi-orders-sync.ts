import {
  getAllKaspiOrdersByState,
  getKaspiOrderEntries,
  getKaspiOrderEntryProduct,
} from "@/lib/integrations/kaspi/orders";
import type {
  KaspiOrder,
  KaspiOrderState,
} from "@/lib/integrations/kaspi/types";
import { DAY_MS } from "@/lib/dashboard/date-range";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

const KASPI_STATES: KaspiOrderState[] = [
  "NEW",
  "SIGN_REQUIRED",
  "PICKUP",
  "DELIVERY",
  "KASPI_DELIVERY",
  "ARCHIVE",
];

const ENTRY_SYNC_CONCURRENCY = 4;

function getPersonName(person?: {
  firstName?: string;
  lastName?: string;
}) {
  return [person?.firstName, person?.lastName]
    .filter(Boolean)
    .join(" ")
    .trim();
}

function epochMsToIso(value: number | null | undefined): string | null {
  return typeof value === "number" ? new Date(value).toISOString() : null;
}

async function mapWithConcurrency<Item, Result>(
  items: Item[],
  limit: number,
  fn: (item: Item) => Promise<Result>,
): Promise<Result[]> {
  const results: Result[] = new Array(items.length);
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await fn(items[index]);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );

  return results;
}

async function getOrderItems(
  orderId: string,
  productNameCache: Map<string, string>,
) {
  try {
    const entries = await getKaspiOrderEntries(orderId);

    return await Promise.all(
      entries.data.map(async (entry) => {
        const productId = entry.relationships?.product?.data?.id;
        let name = "Товар";

        if (productId) {
          const cached = productNameCache.get(productId);

          if (cached) {
            name = cached;
          } else {
            const product = await getKaspiOrderEntryProduct(entry.id);

            name = product.data.attributes.name;
            productNameCache.set(productId, name);
          }
        }

        return {
          name,
          quantity: entry.attributes.quantity,
          totalPrice: entry.attributes.totalPrice,
        };
      }),
    );
  } catch (error) {
    console.error(
      `Не удалось загрузить состав заказа ${orderId}:`,
      error,
    );

    return null;
  }
}

async function mapKaspiOrder(
  order: KaspiOrder,
  productNameCache: Map<string, string>,
  existingItems: unknown,
  history: boolean,
) {
  const attributes = order.attributes;
  const recipient = attributes.recipient ?? attributes.customer;

  const customerName =
    getPersonName(recipient) ||
    getPersonName(attributes.customer) ||
    null;

  const items = history && Array.isArray(existingItems) && existingItems.length > 0
    ? existingItems
    : (await getOrderItems(order.id, productNameCache)) ?? existingItems ?? [];

  return {
    sales_channel: "kaspi",
    external_id: order.id,
    external_order_id: order.id,
    external_code: attributes.code,
    external_status: attributes.status ?? attributes.state,
    status: attributes.state,
    sale_amount: attributes.totalPrice ?? 0,
    delivery_type: attributes.deliveryMode ?? null,
    delivery_cost:
      attributes.deliveryCostForSeller ??
      attributes.deliveryCost ??
      0,
    payment_mode: attributes.paymentMode ?? null,
    customer_phone:
      recipient?.cellPhone ??
      attributes.customer?.cellPhone ??
      null,
    recipient_name: customerName,
    customer_name: customerName,
    order_date: new Date(attributes.creationDate).toISOString(),
    // Real handover event, not the planning/schedule field - see
    // lib/orders/status.ts for why this distinction matters.
    courier_handover_at: epochMsToIso(
      attributes.kaspiDelivery?.courierTransmissionDate,
    ),
    planned_delivery_at: epochMsToIso(attributes.plannedDeliveryDate),
    synced_at: new Date().toISOString(),
    source_payload: order,
    items,
  };
}

export async function syncKaspiOrders(window?: { dateFrom: Date; dateTo: Date }) {
  const supabase = createSupabaseAdminClient();
  const dateTo = window?.dateTo ?? new Date();
  const dateFrom = window?.dateFrom ?? new Date(dateTo.getTime() - 14 * DAY_MS + 1);
  const productNameCache = new Map<string, string>();
  const orders = new Map<string, KaspiOrder>();

  // Query the archive last so an order that moves there mid-sync is saved in its newer state.
  for (const state of KASPI_STATES) {
    for (const order of await getAllKaspiOrdersByState(state, dateFrom, dateTo)) {
      orders.set(order.id, order);
    }
  }

  const orderList = [...orders.values()];
  const batchSize = 100;
  let saved = 0;

  for (let first = 0; first < orderList.length; first += batchSize) {
    const batch = orderList.slice(first, first + batchSize);
    const { data: existing, error: readError } = await supabase.from("sales_orders")
      .select("external_id, items")
      .eq("sales_channel", "kaspi")
      .in("external_id", batch.map((order) => order.id));

    if (readError) throw new Error(`Не удалось прочитать состав заказов: ${readError.message}`);

    const existingItems = new Map(existing.map((row) => [row.external_id, row.items]));
    const rows = await mapWithConcurrency(batch, ENTRY_SYNC_CONCURRENCY, (order) =>
      mapKaspiOrder(order, productNameCache, existingItems.get(order.id), Boolean(window)),
    );

    const { data, error } = await supabase.from("sales_orders")
      .upsert(rows, { onConflict: "sales_channel,external_id" })
      .select("id");

    if (error) throw new Error(`Не удалось сохранить заказы: ${error.message}`);
    saved += data.length;
  }

  return { received: orderList.length, saved, syncedAt: new Date().toISOString() };
}
