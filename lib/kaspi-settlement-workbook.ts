import { createHash } from "node:crypto";
import ExcelJS from "exceljs";
import { isoDay, type Finance } from "./kaspi-analytics";

const fields = ["Дата","Время","Сумма","Стоимость услуг Kaspi","Тип операции","Канал оплаты","Номер операции","Детали покупки"];

export function parseKaspiSettlementRows(rows: unknown[][]) {
  const headerAt=rows.findIndex(row=>fields.every(field=>row.includes(field)));
  if(headerAt<0) throw Error("Не найдены заголовки отчёта «Детальная информация по операциям» Kaspi Pay.");
  if(rows.length-headerAt>12000) throw Error("Разделите финансовый отчёт на файлы до 10 000 операций.");
  const headers=rows[headerAt];
  const duplicates=new Map<string,number>();
  const result: Finance[]=[];

  for(const [offset,row] of rows.slice(headerAt+1).entries()){
    const read=(field:string)=>row[headers.indexOf(field)];
    if(read("Канал оплаты")!=="Магазин на Kaspi.kz") continue;
    const type=read("Тип операции");
    if(type!=="Покупка"&&type!=="Возврат") continue;
    const fail=()=>{throw Error("Проверьте дату, номер и суммы в строке "+(headerAt+offset+2)+" отчёта Kaspi.");};
    const rawDate=read("Дата");
    const dateText=String(rawDate??"").trim();
    const date=rawDate instanceof Date?rawDate.toISOString().slice(0,10)
      : /^\d{2}\.\d{2}\.\d{4}$/.test(dateText)?dateText.split(".").reverse().join("-"):dateText;
    const rawTime=read("Время");
    const time=rawTime instanceof Date?rawTime.toISOString().slice(11,19):String(rawTime??"").trim();
    const order=String(read("Номер операции")??"").trim();
    const amount=parseMinor(read("Сумма"));
    const fee=parseMinor(read("Стоимость услуг Kaspi"));
    const buy=type==="Покупка";
    if(!isoDay(date)||!/^\d{2}:\d{2}:\d{2}$/.test(time)||!/^\d+$/.test(order)||
      amount===null||(buy?amount<=0:amount>=0)||(fee!==null&&(buy?fee>0:fee<0))) fail();
    const title=String(read("Детали покупки")??"").trim().replace(/\s+/g," ");
    // Keep IDs identical to the historical seed, including the Python JSON separators.
    const identity="["+[order,date,time,type,amount,title].map(value=>JSON.stringify(value)).join(", ")+"]";
    const hash=createHash("sha256").update(identity).digest("hex").slice(0,28);
    const occurrence=(duplicates.get(hash)??0)+1;
    duplicates.set(hash,occurrence);
    result.push({event_id:"kaspi:"+hash+":"+occurrence,occurred_on:date,order_code:order,
      kind:buy?"sale":"refund",sku:null,product_name:title||null,brand:null,category:null,
      amount_kzt:Math.abs(amount!)/100,services_kzt:fee===null?null:Math.abs(fee)/100,
      commission_kzt:null,delivery_kzt:null,cost_kzt:null});
  }
  if(!result.length) throw Error("В файле нет покупок и возвратов канала «Магазин на Kaspi.kz».");
  if(result.length>10000) throw Error("Максимум 10 000 операций за одну загрузку.");
  return result;
}

function parseMinor(value:unknown){
  if(typeof value==="number") return Number.isFinite(value)?Math.round(value*100):null;
  const text=String(value??"").trim().replace(/\s/g,"");
  const normalized=text.includes(".")?text.replaceAll(",",""):text.replace(",",".");
  return /^-?\d{1,12}(\.\d{1,2})?$/.test(normalized)?Math.round(Number(normalized)*100):null;
}

export async function readKaspiSettlement(file:File){
  const workbook=new ExcelJS.Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  for(const sheet of workbook.worksheets){
    const rows:unknown[][]=[];
    sheet.eachRow(row=>{
      const values=Array.from({length:row.cellCount},(_,i)=>{
        const cell=row.getCell(i+1);
        return typeof cell.value==="number"||cell.value instanceof Date?cell.value:cell.text.trim();
      });
      rows.push(values);
    });
    if(rows.some(row=>fields.every(field=>row.includes(field)))) return parseKaspiSettlementRows(rows);
  }
  throw Error("Не найден лист с детализацией операций Kaspi Pay.");
}
