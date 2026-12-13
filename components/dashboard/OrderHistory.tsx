import Link from "next/link";
import { ordersHref } from "@/lib/dashboard/date-range";
import type { OrderMonth } from "@/lib/dashboard/queries";
import { formatMoney } from "@/lib/orders/format";

const monthFormat = new Intl.DateTimeFormat("ru-RU", {
  month: "long",
  year: "numeric",
  timeZone: "Asia/Almaty",
});

const columns = [
  { field: "count", title: "Все", status: "" },
  { field: "completed", title: "Завершены", status: "COMPLETED" },
  { field: "cancelled", title: "Отменены", status: "CANCELLED" },
  { field: "returned", title: "Возвращены", status: "RETURNED" },
] as const;

export default function OrderHistory({ months }: { months: OrderMonth[] }) {
  return (
    <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">Заказы по месяцам</h2>
      {months.length ? (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full whitespace-nowrap text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th scope="col" className="py-2 pr-4 text-left font-medium">Месяц</th>
                {columns.map(({ field, title }) => (
                  <th key={field} scope="col" className="px-3 py-2 text-right font-medium">{title}</th>
                ))}
                <th scope="col" className="py-2 pl-3 text-right font-medium">Сумма завершённых</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {months.map((month) => (
                <tr key={month.key}>
                  <th scope="row" className="py-3 pr-4 text-left font-medium capitalize">
                    <Link prefetch={false} href={ordersHref(month)} className="text-blue-700 hover:underline">
                      {monthFormat.format(month.from)}
                    </Link>
                  </th>
                  {columns.map(({ field, status }) => (
                    <td key={field} className="px-3 py-3 text-right tabular-nums">
                      {month[field] > 0
                        ? <Link prefetch={false} className="font-semibold text-blue-700 hover:underline" href={ordersHref(month, status ? { status } : {})}>{month[field]}</Link>
                        : <span className="text-slate-400">0</span>}
                    </td>
                  ))}
                  <td className="py-3 pl-3 text-right font-semibold tabular-nums">{formatMoney(month.completedAmount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-3 text-sm text-slate-500">За выбранный период заказов нет</p>
      )}
    </section>
  );
}
