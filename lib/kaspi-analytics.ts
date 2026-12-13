export type Money = number | string;
type Product = { sku: string | null; product_name: string | null; brand: string | null; category: string | null };
export type Finance = Product & {
  event_id: string; occurred_on: string; order_code: string; kind: "sale" | "refund";
  amount_kzt: Money; services_kzt: Money | null; commission_kzt: Money | null;
  delivery_kzt: Money | null; cost_kzt: Money | null;
};
export type Ads = Product & { occurred_on: string; campaign: string; clicks: number; spend_kzt: Money };
export type Inbound = Product & {
  shipment_id: string; line_id: string; supplier: string; warehouse: string;
  shipped: number; received: number; eta: string | null;
};

export const headers = {
  finance: ["event_id", "occurred_on", "order_code", "kind", "sku", "product_name", "brand", "category",
    "amount_kzt", "services_kzt", "commission_kzt", "delivery_kzt", "cost_kzt"],
  ads: ["occurred_on", "campaign", "sku", "product_name", "brand", "category", "clicks", "spend_kzt"],
  inbound: ["shipment_id", "line_id", "sku", "product_name", "brand", "category", "supplier", "warehouse", "shipped", "received", "eta"],
} as const;
export type ImportKind = keyof typeof headers;

export function isoDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

export function minor(value: Money) {
  return Math.round(Number(value) * 100);
}

export function services(row: Finance) {
  if (row.services_kzt !== null) return minor(row.services_kzt);
  if (row.commission_kzt === null || row.delivery_kzt === null) return null;
  return minor(row.commission_kzt) + minor(row.delivery_kzt);
}

export function totals(rows: Finance[], allRows: Finance[] = rows) {
  const incompleteOrders = new Set(allRows.filter(r => r.cost_kzt === null || services(r) === null).map(r => r.order_code));
  const purchases = new Map<string, number>();
  const coveredOrders = new Set<string>();
  let sales = 0, refunds = 0, coveredSales = 0, coveredRows = 0, earned = 0;
  let commission = 0, delivery = 0, fees = 0, feeRows = 0, commissionRows = 0, deliveryRows = 0;
  for (const row of rows) {
    const amount = minor(row.amount_kzt);
    const sign = row.kind === "sale" ? 1 : -1;
    const charge = services(row);
    if (sign > 0) {
      sales += amount;
      purchases.set(row.order_code, (purchases.get(row.order_code) ?? 0) + amount);
    } else refunds += amount;
    if (charge !== null) { fees += sign * charge; feeRows++; }
    if (row.commission_kzt !== null) { commission += sign * minor(row.commission_kzt); commissionRows++; }
    if (row.delivery_kzt !== null) { delivery += sign * minor(row.delivery_kzt); deliveryRows++; }
    if (!incompleteOrders.has(row.order_code) && row.cost_kzt !== null && charge !== null) {
      coveredOrders.add(row.order_code);
      coveredRows++;
      coveredSales += sign * amount;
      earned += sign * (amount - charge - minor(row.cost_kzt));
    }
  }
  const checks = [...purchases.values()].sort((a,b) => a-b);
  const middle = checks.length ? (checks[Math.floor(checks.length/2)] + checks[Math.floor((checks.length-1)/2)])/2 : null;
  return { sales, refunds, net: sales-refunds, orders: purchases.size, feeRows, commissionRows, deliveryRows,
    fees: feeRows ? fees : null, commission: commissionRows ? commission : null, delivery: deliveryRows ? delivery : null,
    average: purchases.size ? sales/purchases.size : null, median: middle, coveredRows, coveredOrders: coveredOrders.size,
    earned: coveredRows ? earned : null, coveredSales,
    margin: coveredSales > 0 ? earned/coveredSales : null };
}

export function parseImport(kind: ImportKind, cells: string[][]) {
  const [first, ...records] = cells;
  if (!first || !headers[kind].every(name => first.includes(name))) throw Error("Используйте заголовки шаблона для выбранного источника.");
  if (new Set(first).size !== first.length) throw Error("Заголовки файла повторяются.");
  if (!records.length && kind !== "inbound") throw Error("Файл пуст.");
  if (records.length > 10000) throw Error("Максимум 10 000 строк за одну загрузку.");
  const unique = new Set<string>();
  return records.map((record, index) => {
    const r = Object.fromEntries(first.map((header, i) => [header, record[i]?.trim() ?? ""]));
    const fail = (message: string): never => { throw Error("Строка " + (index+2) + ": " + message); };
    const need = (key: string) => r[key] || fail("заполните " + key);
    const date = (key: string, required = true) => {
      if (!r[key] && !required) return null;
      if (!isoDay(r[key])) fail(key + " должен быть датой ГГГГ-ММ-ДД");
      return r[key];
    };
    const number = (key: string, required = true, integer = false) => {
      if (!r[key] && !required) return null;
      const value = r[key].replaceAll(",", ".").replace(/\s/g, "");
      if (!(integer ? /^\d{1,9}$/ : /^\d{1,12}(\.\d{1,2})?$/).test(value)) fail("проверьте " + key);
      return Number(value);
    };
    const identity = (...parts: string[]) => {
      const key = JSON.stringify(parts);
      if (unique.has(key)) fail("повтор ключа строки");
      unique.add(key);
    };
    const product = { sku:r.sku || null, product_name:r.product_name || null, brand:r.brand || null, category:r.category || null };
    if (kind === "finance") {
      const event_id=need("event_id");
      identity(event_id);
      const eventKind=r.kind==="sale"||r.kind==="refund"?r.kind:fail("kind должен быть sale или refund");
      const amount_kzt=number("amount_kzt")!;
      if (!amount_kzt) fail("сумма должна быть больше нуля");
      const services_kzt=number("services_kzt", false);
      const commission_kzt=number("commission_kzt", false);
      const delivery_kzt=number("delivery_kzt", false);
      if (services_kzt !== null && minor(services_kzt) < minor(commission_kzt ?? 0) + minor(delivery_kzt ?? 0)) {
        fail("стоимость услуг меньше суммы известных компонентов");
      }
      return {...product,event_id,occurred_on:date("occurred_on")!,order_code:need("order_code"),kind:eventKind,
        amount_kzt,services_kzt,commission_kzt,delivery_kzt,cost_kzt:number("cost_kzt",false)} satisfies Finance;
    }
    if (kind === "ads") {
      const occurred_on=date("occurred_on")!, campaign=need("campaign"), sku=need("sku");
      identity(occurred_on,campaign,sku);
      return {...product,sku,occurred_on,campaign,clicks:number("clicks",true,true)!,spend_kzt:number("spend_kzt")!} satisfies Ads;
    }
    const shipment_id=need("shipment_id"), line_id=need("line_id"), sku=need("sku");
    identity(shipment_id,line_id);
    const shipped=number("shipped",true,true)!, received=number("received",true,true)!;
    if (received>shipped) fail("принято больше, чем отгружено");
    return {...product,sku,shipment_id,line_id,shipped,received,eta:date("eta",false),
      supplier:r.supplier,warehouse:r.warehouse} satisfies Inbound;
  });
}
