"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { headers, type ImportKind } from "@/lib/kaspi-analytics";

const titles = {finance:"Продажи, возвраты и услуги", ads:"Реклама по SKU", inbound:"Полный снимок поставок"};

export default function ImportAnalytics(){
  const router=useRouter();
  const [kind,setKind]=useState<ImportKind>("finance");
  const [pending,setPending]=useState(false);
  const [message,setMessage]=useState("");
  return <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={async event=>{
    event.preventDefault();
    setPending(true);
    setMessage("");
    try{
      const response=await fetch("/api/kaspi/analytics/import",{method:"POST",body:new FormData(event.currentTarget)});
      const result=await response.json() as {rows?:number;error?:string};
      if(!response.ok) throw Error(result.error??"Импорт не выполнен.");
      setMessage("Обработано строк: "+(result.rows??0));
      router.refresh();
    }catch(error){
      setMessage(error instanceof Error?error.message:"Ошибка загрузки.");
    }finally{
      setPending(false);
    }
  }}>
    <label className="grid gap-1">Источник
      <select className="rounded border px-2 py-1" name="kind" value={kind} onChange={event=>setKind(event.target.value as ImportKind)}>
        {Object.entries(titles).map(([key,title])=><option key={key} value={key}>{title}</option>)}
      </select>
    </label>
    {kind==="inbound"&&<label className="grid gap-1">Дата снимка<input className="rounded border px-2 py-1" name="snapshot_on" type="date" required /></label>}
    <label className="grid gap-1">Файл {kind==="finance"?"CSV или XLSX":"CSV"}<input name="file" type="file" accept={kind==="finance"?".csv,.xlsx":".csv,text/csv"} required /></label>
    <button className="api-link" disabled={pending} type="submit">{pending?"Загружаю…":"Импортировать"}</button>
    <a className="api-link" download={kind+".csv"} href={"data:text/csv;charset=utf-8,"+encodeURIComponent("\uFEFF"+headers[kind].join(";")+"\r\n")}>Скачать шаблон</a>
    <p className="basis-full text-slate-600" role="status">{message || (kind==="finance"
      ?"Примет исходный XLSX Kaspi Pay с детализацией операций или CSV по шаблону. В CSV суммы положительные; для возврата используйте refund. Пустая себестоимость означает пробел в данных."
      :kind==="inbound"?"Повторная загрузка той же даты заменяет снимок целиком. Пустой снимок подтверждает отсутствие позиций."
      :"Загрузите строки кампаний по дню и SKU. CPC рассчитывается по рекламным кликам.")}</p>
  </form>;
}
