import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient, createSupabaseAdminClient } from "@/lib/supabase/server";
import { isOrderInTransit } from "@/lib/orders/status";
import { orderStatusLabel } from "@/lib/orders/format";
import { minor, services, totals, type Ads, type Finance, type Inbound } from "@/lib/kaspi-analytics";
import SyncKaspiButton from "../orders/SyncKaspiButton";
import ImportAnalytics from "./ImportAnalytics";

export const dynamic = "force-dynamic";

type Search = { year?: string; month?: string; brand?: string; category?: string; sku?: string; group?: string; order?:string };
type Order = {id:string; external_code:string; external_status:string; status:string; order_date:string; synced_at:string|null; courier_handover_at:string|null};
type Snapshot = {snapshot_on:string; imported_at:string; lines:Inbound[]};
type WithImport<T> = T & {imported_at:string};
const locale = new Intl.NumberFormat("ru-RU",{style:"currency",currency:"KZT",minimumFractionDigits:2,maximumFractionDigits:2});
const rate = new Intl.NumberFormat("ru-RU",{style:"percent",maximumFractionDigits:2});
const money=(v:number|null)=>v===null?"—":locale.format(v/100);
const percent=(x:number|null)=>x===null?"—":rate.format(x);
const box="rounded-lg border border-slate-200 bg-white p-4 text-slate-900";
const cell="whitespace-nowrap border-b border-slate-200 px-3 py-2 text-right";
const left=cell+" !text-left";
const dayAt=(date:Date)=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Almaty"}).format(date);
const synced=(value:string|null)=>value ? new Intl.DateTimeFormat("ru-RU",{dateStyle:"short",timeStyle:"short",timeZone:"Asia/Almaty"}).format(new Date(value)) : "Нет данных";

async function readAll<T>(query:(from:number,to:number)=>PromiseLike<{data:unknown;error:{message:string}|null}>) {
  const rows:T[]=[];
  const size=500;
  for(let from=0;;from+=size){
    const result=await query(from,from+size-1);
    if(result.error) throw Error(result.error.message);
    const page=result.data as T[]|null;
    if(!page?.length) return rows;
    rows.push(...page);
    if(page.length<size) return rows;
  }
}

function latest(values:(string|null|undefined)[]){
  return values.reduce<string|null>((last,x)=>x&&(!last||x>last)?x:last,null);
}

function Table({titles, rows}:{titles:string[];rows:{key:string;values:(string|number|null)[]}[]}){
  return <div className="mt-2 overflow-auto"><table className="w-full text-sm tabular-nums"><thead><tr>
    {titles.map((title,i)=><th className={i===0?left:cell} scope="col" key={title}>{title}</th>)}
  </tr></thead><tbody>{rows.map(row=><tr key={row.key}>
    <th className={left} scope="row">{row.values[0]}</th>
    {row.values.slice(1).map((value,i)=><td className={cell} key={i}>{value??"—"}</td>)}
  </tr>)}</tbody></table></div>;
}

export default async function AnalyticsPage({searchParams}:{searchParams:Promise<Search>}){
  const session=await createClient();
  const {data:{user}}=await session.auth.getUser();
  if(!user) redirect("/login");
  const query=await searchParams;
  const year=typeof query.year==="string"&&/^20\d\d$/.test(query.year)?query.year:dayAt(new Date()).slice(0,4);
  const month=typeof query.month==="string"&&/^(0[1-9]|1[0-2])$/.test(query.month)?query.month:"";
  const group=query.group==="brand"||query.group==="category"?query.group:"sku";
  const brand=typeof query.brand==="string"?query.brand:"";
  const category=typeof query.category==="string"?query.category:"";
  const sku=typeof query.sku==="string"?query.sku.trim():"";
  const order=typeof query.order==="string"?query.order.trim():"";
  const yearStart=year+"-01-01", nextYear=String(Number(year)+1)+"-01-01";
  const supabase=createSupabaseAdminClient();
  const orderFields="id,external_code,external_status,status,order_date,synced_at,courier_handover_at";

  const sources = await Promise.all([
      readAll<WithImport<Finance>>((from,to)=>supabase.from("kaspi_analytics_finance").select("*")
        .gte("occurred_on",yearStart).lt("occurred_on",nextYear).order("event_id").range(from,to)),
      readAll<WithImport<Ads>>((from,to)=>supabase.from("kaspi_analytics_ads").select("*")
        .gte("occurred_on",yearStart).lt("occurred_on",nextYear).order("occurred_on").order("campaign").order("sku").range(from,to)),
      readAll<Order>((from,to)=>supabase.from("sales_orders").select(orderFields)
        .eq("sales_channel","kaspi").gte("order_date",yearStart+"T00:00:00+05:00").lt("order_date",nextYear+"T00:00:00+05:00").order("id").range(from,to)),
      readAll<Order>((from,to)=>supabase.from("sales_orders").select(orderFields)
        .eq("sales_channel","kaspi").in("status",["DELIVERY","KASPI_DELIVERY","PICKUP"]).not("courier_handover_at","is",null).order("id").range(from,to)),
      supabase.from("kaspi_analytics_inbound").select("snapshot_on,imported_at,lines").order("snapshot_on",{ascending:false}).limit(1).maybeSingle(),
  ]).catch((error: unknown)=>{
    console.error("Kaspi analytics:",error instanceof Error ? error.message : "unknown");
    return null;
  });
  if(!sources||sources[4].error) return <div className="orders-page"><div className="orders-shell"><section className={box}>
    <h1 className="text-xl font-semibold">Аналитика Kaspi</h1>
    <p className="mt-2">Не удалось прочитать источники. Проверьте, что миграция аналитики применена и база доступна, затем обновите страницу.</p>
  </section></div></div>;
  const [finance,ads,orders,transitCandidates,snapshot]=sources;
  const inbound=snapshot.data as Snapshot|null;
  const includes=(r:{brand:string|null;category:string|null;sku:string|null})=>
    (!brand||brand===r.brand)&&(!category||category===r.category)&&(!sku||sku===r.sku);
  const period=(date:string)=>!month||date.startsWith(year+"-"+month);
  const f=finance.filter(r=>period(r.occurred_on)&&includes(r));
  const a=ads.filter(r=>period(r.occurred_on)&&includes(r));
  const stock=(inbound?.lines??[]).filter(includes).filter(r=>r.shipped>r.received);
  const matchingOrderCodes=new Set(f.map(r=>r.order_code));
  const hasProductFilter=Boolean(brand||category||sku);
  const operational=orders.filter(r=>period(dayAt(new Date(r.order_date)))&&(!hasProductFilter||matchingOrderCodes.has(r.external_code)))
    .sort((a,b)=>b.order_date.localeCompare(a.order_date));
  const courier=transitCandidates.filter(r=>isOrderInTransit({kaspiState:r.status,kaspiDisposition:r.external_status,courierHandoverAt:r.courier_handover_at}));
  const fin=totals(f,finance);
  const missing=f.filter(r=>r.cost_kzt===null||services(r)===null);
  const clicks=a.reduce((sum,r)=>sum+r.clicks,0);
  const spend=a.reduce((sum,r)=>sum+minor(r.spend_kzt),0);
  const keys=[...new Set([...f,...a,...stock].map(r=>r[group]??"Не определён"))].sort((x,y)=>x.localeCompare(y,"ru",{numeric:true}));
  const months=[...new Set(f.map(r=>r.occurred_on.slice(0,7)))].sort();
  const dimensions=[...finance,...ads,...(inbound?.lines??[])];
  const labels=(field:"brand"|"category")=>[...new Set(dimensions.map(r=>r[field]).filter((x):x is string=>Boolean(x)))].sort((x,y)=>x.localeCompare(y,"ru"));
  const cards=[
    ["Заказы Kaspi",String(operational.length),hasProductFilter?"По совпавшим номерам финансового реестра":"По дате создания"],
    ["Продажи после возвратов",f.length?money(fin.net):"Нет данных","По дате финансовой операции"],
    [fin.coveredRows===f.length&&f.length?"Маржинальный доход":"Доход покрытых заказов",
      money(fin.earned),fin.earned===null?"Нужны услуги Kaspi и себестоимость":fin.coveredRows+" из "+f.length+" строк · "+percent(fin.margin)],
    ["Средний чек",money(fin.average),"Медиана · "+money(fin.median)],
  ];
  return <div className="orders-page"><div className="orders-shell space-y-4">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="text-2xl font-semibold">Аналитика Kaspi</h1><p className="text-sm text-slate-600">Месяц, бренд, категория, товар и SKU</p></div>
      <SyncKaspiButton />
    </header>
    <form className={box+" flex flex-wrap items-end gap-3"}>
      <label className="grid gap-1">Год<input className="w-24 rounded border px-2 py-1" type="number" name="year" min="2000" max="2099" defaultValue={year}/></label>
      <label className="grid gap-1">Месяц<select className="rounded border px-2 py-1" name="month" defaultValue={month}>
        <option value="">Весь год</option>
        {Array.from({length:12},(_,i)=>{const value=String(i+1).padStart(2,"0");return <option key={value} value={value}>{new Intl.DateTimeFormat("ru-RU",{month:"long",timeZone:"UTC"}).format(new Date(Date.UTC(2026,i,1)))}</option>;})}
      </select></label>
      {(["brand","category"] as const).map(field=><label className="grid gap-1" key={field}>{field==="brand"?"Бренд":"Категория"}
        <select className="max-w-48 rounded border px-2 py-1" name={field} defaultValue={field==="brand"?brand:category}>
          <option value="">Все</option>{labels(field).map(value=><option key={value}>{value}</option>)}
        </select>
      </label>)}
      <label className="grid gap-1">Kaspi SKU<input className="w-36 rounded border px-2 py-1" name="sku" defaultValue={sku}/></label>
      <label className="grid gap-1">Разрез<select className="rounded border px-2 py-1" name="group" defaultValue={group}>
        <option value="sku">Товары и SKU</option><option value="brand">Бренды</option><option value="category">Категории</option>
      </select></label>
      <button className="api-link">Применить</button>
    </form>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map(([title,value,note])=><section className={box} key={title}><h2 className="text-sm text-slate-600">{title}</h2>
        <p className="text-xl font-semibold tabular-nums">{value}</p><p className="text-sm text-slate-600">{note}</p>
      </section>)}
    </div>
    <div className="grid gap-3 lg:grid-cols-2">
      <section className={box}><h2 className="font-semibold">Услуги Kaspi</h2>
        <dl className="mt-2 grid grid-cols-[1fr_auto] gap-y-2 tabular-nums">
          <dt>Всего по заполненным строкам ({fin.feeRows}/{f.length})</dt><dd>{money(fin.fees)}</dd>
          <dt>Комиссия ({fin.commissionRows}/{f.length})</dt><dd>{money(fin.commission)}</dd>
          <dt>Доставка ({fin.deliveryRows}/{f.length})</dt><dd>{money(fin.delivery)}</dd>
        </dl>
        {f.length>fin.coveredRows&&<p className="mt-3 text-sm text-slate-600">Маржа показана по заказам, для которых в загруженных операциях выбранного года есть все услуги и себестоимость, включая восстановление по возвратам. Покрытая выручка · {money(fin.coveredSales)}.</p>}
        {missing.length>0&&<details className="mt-2 text-sm">
          <summary className="cursor-pointer font-medium text-blue-700">Строки с недостающими данными · {missing.length}</summary>
          <ul className="mt-1 space-y-1">{missing.slice(0,20).map(r=><li key={r.event_id}>
            {r.occurred_on} · № {r.order_code} · {r.kind==="refund"?"Возврат":"Продажа"} · {money(minor(r.amount_kzt))} · {r.cost_kzt===null?"нет себестоимости":""}{r.cost_kzt===null&&services(r)===null?" и ":""}{services(r)===null?"нет услуг":""}
          </li>)}</ul>
          {missing.length>20&&<p>Первые 20 строк. Уточните период или товар с помощью фильтров.</p>}
        </details>}
      </section>
      <section className={box}><h2 className="font-semibold">Движение товаров</h2>
        <p className="mt-2">От поставщика на склад · {inbound?stock.reduce((sum,r)=>sum+r.shipped-r.received,0)+" шт.":"Нет снимка"}</p>
        <p className="mt-2">У курьера к клиенту · <Link className="text-blue-700 underline" href="/orders?filter=transit">{courier.length} заказов</Link></p>
        <p className="mt-2 text-sm text-slate-600">Снимок поставок · {inbound?.snapshot_on??"—"}. Курьерские заказы показаны на сейчас по всем месяцам и товарам.</p>
      </section>
    </div>
    <section className={box}><h2 className="font-semibold">Разрез продаж и рекламы</h2>
      <p className="my-2 text-sm text-slate-600">Реклама · {a.length?clicks+" кликов · "+money(spend)+" · CPC "+money(clicks?spend/clicks:null):"Нет выгрузки за выбранный период"}. Поставки показаны по последнему снимку.</p>
      <Table titles={["Разрез","Чистые продажи","Средний чек","Доход покрытых заказов","Маржинальность","Рекламные клики","Расход","В пути, шт."]}
        rows={keys.map(key=>{
          const match=(r:{brand:string|null;category:string|null;sku:string|null})=>(r[group]??"Не определён")===key;
          const fs=f.filter(match), as=a.filter(match), P=stock.filter(match), m=totals(fs,finance);
          const name=group==="sku"?[...fs,...as,...P].find(r=>r.product_name)?.product_name:null;
          return {key,values:[name?key+" · "+name:key,fs.length?money(m.net):null,money(m.average),money(m.earned),percent(m.margin),
            as.length?as.reduce((sum,r)=>sum+r.clicks,0):null,money(as.length?as.reduce((sum,r)=>sum+minor(r.spend_kzt),0):null),
            inbound?P.reduce((sum,r)=>sum+r.shipped-r.received,0):null]};
        })}/>
      {!keys.length&&<p className="mt-2 text-sm text-slate-600">Загрузите финансовый реестр, отчёт рекламы или снимок поставок.</p>}
    </section>
    <section className={box}><h2 className="font-semibold">По месяцам</h2>
      <Table titles={["Месяц","Продажи","Возвраты","Услуги","Доход покрытых заказов","Маржинальность"]}
        rows={months.map(m=>{const x=totals(f.filter(r=>r.occurred_on.startsWith(m)),finance);
          return {key:m,values:[m,money(x.sales),money(x.refunds),money(x.fees),money(x.earned),percent(x.margin)]};})}/>
    </section>
      <section className={box}><h2 className="font-semibold">Заказы Kaspi</h2>
        <p className="mt-1 text-sm text-slate-600">Последние 30 заказов в срезе. Поиск номера показывает финансовые строки за выбранный год независимо от месяца и товара.</p>
        <form className="mt-2 flex flex-wrap items-end gap-2">
          {Object.entries({year,month,brand,category,sku,group}).map(([key,value])=><input key={key} type="hidden" name={key} value={value}/>)}
          <label className="grid gap-1">Номер заказа<input className="rounded border px-2 py-1" name="order" defaultValue={order} inputMode="numeric" required /></label>
          <button className="api-link">Открыть заказ</button>
        </form>
        {order ? <Table titles={["Операция № "+order,"Дата","Товар","SKU","Сумма","Услуги","Себестоимость"]}
          rows={finance.filter(r=>r.order_code===order).map(r=>({key:r.event_id,values:[r.kind==="sale"?"Покупка":"Возврат",r.occurred_on,r.product_name,r.sku,
            money(minor(r.amount_kzt)),money(services(r)),money(r.cost_kzt===null?null:minor(r.cost_kzt))]}))}/>
          : <Table titles={["Номер заказа","Дата заказа","Статус"]} rows={operational.slice(0,30).map(r=>({key:r.id,values:[r.external_code,dayAt(new Date(r.order_date)),orderStatusLabel(r.external_status||r.status)]}))}/>}
        {order&&!finance.some(r=>r.order_code===order)&&<p className="mt-2 text-sm text-slate-600">Финансовых строк за выбранный год не найдено.</p>}
      </section>
    <section className={box}><h2 className="font-semibold">Приёмка и сроки поставок</h2>
      <Table titles={["Поставка","SKU","Поставщик","Склад","Отгружено","Принято","В пути","ETA"]}
        rows={stock.map(r=>({key:JSON.stringify([r.shipment_id,r.line_id]),values:[r.shipment_id,r.sku,r.supplier,r.warehouse,r.shipped,r.received,r.shipped-r.received,r.eta]}))}/>
    </section>
    <section className={box}><h2 className="font-semibold">Источники</h2>
      <p className="mt-1 text-sm text-slate-600">Заказы · {synced(latest([...orders,...transitCandidates].map(r=>r.synced_at)))} | Финансовый реестр · {synced(latest(finance.map(r=>r.imported_at)))} | Реклама · {synced(latest(ads.map(r=>r.imported_at)))} | Поставки · {synced(inbound?.imported_at??null)}</p>
      <ImportAnalytics />
    </section>
  </div></div>;
}
