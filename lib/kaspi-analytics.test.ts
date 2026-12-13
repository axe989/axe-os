import {describe,expect,it} from "vitest";
import {headers,parseImport,totals,type Finance} from "./kaspi-analytics";
import {parseKaspiSettlementRows} from "./kaspi-settlement-workbook";

const sale:Finance={
  event_id:"s",occurred_on:"2026-01-22",order_code:"a",kind:"sale",sku:"1",product_name:"Товар",
  brand:null,category:null,amount_kzt:20000,services_kzt:1900.25,
  commission_kzt:null,delivery_kzt:null,cost_kzt:12500,
};

describe("Kaspi analytics",()=>{
  it("excludes a purchase from margin when its refund cost is unknown",()=>{
    const refund:Finance={...sale,event_id:"r",occurred_on:"2026-02-01",kind:"refund",cost_kzt:null};
    expect(totals([sale],[sale,refund]).earned).toBe(null);
    expect(totals([sale],[sale,refund]).net).toBe(2000000);
    expect(totals([sale,{...refund,cost_kzt:12500}]).earned).toBe(0);
  });

  it("does not duplicate commission and delivery when the charged total is present",()=>{
    const complete={...sale,commission_kzt:1200,delivery_kzt:600};
    const report=totals([complete]);
    expect(report.fees).toBe(190025);
    expect(report.earned).toBe(559975);
    expect(report.commission).toBe(120000);
    expect(totals([sale]).delivery).toBe(null);
    expect(totals([{...sale,kind:"refund",cost_kzt:0}]).earned).toBe(-1809975);
  });

  it("rejects duplicate IDs and a service breakdown greater than the total",()=>{
    const row=["i","2026-01-01","001","sale","SKU","","","","31","4","2","1","20"];
    expect(parseImport("finance",[[...headers.finance],row])).toMatchObject([{order_code:"001",amount_kzt:31}]);
    expect(()=>parseImport("finance",[[...headers.finance],row,row])).toThrow(/повтор/);
    const invalid=[...row]; invalid[11]="8";
    expect(()=>parseImport("finance",[[...headers.finance],invalid])).toThrow(/меньше/);
  });

  it("keeps stable financial IDs across repeated Kaspi Pay exports and leaves fees unallocated",()=>{
    const cols=["Дата","Время","Сумма","Стоимость услуг Kaspi","Тип операции","Канал оплаты","Номер операции","Детали покупки"];
    const row=["10.01.2026","10:00:00","-20,000.00","1,900.25","Возврат","Магазин на Kaspi.kz","000001","Тестовый товар"];
    const [record]=parseKaspiSettlementRows([["Детализация"],cols,row]);
    expect(record).toMatchObject({kind:"refund",amount_kzt:20000,services_kzt:1900.25,cost_kzt:null,commission_kzt:null,delivery_kzt:null});
    expect(parseKaspiSettlementRows([cols,row])[0].event_id).toBe(record.event_id);
    expect(parseKaspiSettlementRows([cols,row,row])[1].event_id).not.toBe(record.event_id);
  });
});
