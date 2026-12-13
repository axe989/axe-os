import { kaspiRequest } from "./client";
import type {
  KaspiMasterProductResponse,
  KaspiOrder,
  KaspiOrderEntriesResponse,
  KaspiOrdersResponse,
  KaspiOrderState,
} from "./types";

export interface GetKaspiOrdersOptions {
  page?: number;
  pageSize?: number;
  state: KaspiOrderState;
  dateFrom?: Date;
  dateTo?: Date;
}

export async function getKaspiOrders(
  options: GetKaspiOrdersOptions,
): Promise<KaspiOrdersResponse> {
  const {
    page = 0,
    pageSize = 100,
    state,
    dateFrom,
    dateTo,
  } = options;

  const params = new URLSearchParams();

  params.set("page[number]", String(page));
  params.set("page[size]", String(Math.min(pageSize, 100)));
  params.set("filter[orders][state]", state);
  params.set("include[orders]", "user");

  if (dateFrom) {
    params.set(
      "filter[orders][creationDate][$ge]",
      String(dateFrom.getTime()),
    );
  }

  if (dateTo) {
    params.set(
      "filter[orders][creationDate][$le]",
      String(dateTo.getTime()),
    );
  }

  return kaspiRequest<KaspiOrdersResponse>("/orders", params);
}

export async function getAllKaspiOrdersByState(
  state: KaspiOrderState,
  dateFrom?: Date,
  dateTo?: Date,
): Promise<KaspiOrder[]> {
  const orders: KaspiOrder[] = [];
  const seen = new Set<string>();
  const pageSize = 100;

  for (let page = 0; ; page += 1) {
    const response = await getKaspiOrders({ page, pageSize, state, dateFrom, dateTo });
    const pageCount = response.meta?.pageCount
      ?? (response.meta?.totalCount === undefined
        ? undefined
        : Math.ceil(response.meta.totalCount / pageSize));

    const previousCount = orders.length;
    for (const order of response.data) {
      if (!seen.has(order.id)) {
        seen.add(order.id);
        orders.push(order);
      }
    }

    if (pageCount !== undefined ? page + 1 >= pageCount : response.data.length < pageSize) {
      break;
    }
    if (orders.length === previousCount || page >= 1000) {
      throw new Error(`Неполный ответ Kaspi для состояния ${state}`);
    }
  }

  return orders;
}

export async function getKaspiOrderEntries(
  orderId: string,
): Promise<KaspiOrderEntriesResponse> {
  return kaspiRequest<KaspiOrderEntriesResponse>(
    `/orders/${orderId}/entries`,
  );
}

export async function getKaspiOrderEntryProduct(
  orderEntryId: string,
): Promise<KaspiMasterProductResponse> {
  return kaspiRequest<KaspiMasterProductResponse>(
    `/orderentries/${orderEntryId}/product`,
  );
}