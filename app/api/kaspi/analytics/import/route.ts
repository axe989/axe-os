import { Readable } from "node:stream";
import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { createClient, createSupabaseAdminClient } from "@/lib/supabase/server";
import { headers, isoDay, parseImport, type ImportKind } from "@/lib/kaspi-analytics";
import { readKaspiSettlement } from "@/lib/kaspi-settlement-workbook";

const targets = {
  finance: ["kaspi_analytics_finance", "event_id"],
  ads: ["kaspi_analytics_ads", "occurred_on,campaign,sku"],
  inbound: ["kaspi_analytics_inbound", "snapshot_on"],
} as const;

export async function POST(request: Request) {
  const session = await createClient();
  const { data: { user } } = await session.auth.getUser();
  if (!user) return NextResponse.json({ error: "Войдите в AXE OS." }, { status: 401 });

  const form = await request.formData().catch(() => null);
  const kind = form?.get("kind");
  const file = form?.get("file");
  if (typeof kind !== "string" || !Object.hasOwn(headers, kind) || !(file instanceof File)) {
    return NextResponse.json({ error: "Выберите источник и файл." }, { status: 400 });
  }
  if (file.size > 3_000_000) return NextResponse.json({ error: "Файл превышает 3 МБ." }, { status: 413 });
  const importKind = kind as ImportKind;
  const snapshot = String(form?.get("snapshot_on") ?? "");
  if (importKind === "inbound" && !isoDay(snapshot)) {
    return NextResponse.json({ error: "Укажите дату снимка поставок." }, { status: 400 });
  }

  let rows;
  try {
    if(importKind==="finance"&&/\.xlsx$/i.test(file.name)){
      rows=await readKaspiSettlement(file);
    }else{
    const workbook = new ExcelJS.Workbook();
    const text = (await file.text()).replace(/^\uFEFF/, "");
    const delimiter = text.split(/\r?\n/,1)[0].includes(";") ? ";" : ",";
    const sheet = await workbook.csv.read(Readable.from([text]), { parserOptions: { delimiter }, map: value => value });
    const cells: string[][] = [];
    sheet.eachRow(row => {
      const values = Array.from({length:row.cellCount}, (_,i)=>row.getCell(i+1).text.trim());
      if (values.some(Boolean)) cells.push(values);
    });
    rows = parseImport(importKind, cells);
    }
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Ошибка чтения CSV." }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  const [table,onConflict] = targets[importKind];
  const imported_at = new Date().toISOString();
  const { error } = importKind==="inbound"
    ? await supabase.from(table).upsert({snapshot_on:snapshot, lines:rows, imported_at},{onConflict})
    : await supabase.from(table).upsert(rows.map(r=>({...r,imported_at})),{onConflict});
  if (error) {
    console.error("Kaspi analytics import:", error.code);
    return NextResponse.json({ error: "Импорт не записан. Проверьте миграцию базы и повторите загрузку." }, { status: 500 });
  }
  return NextResponse.json({ rows: rows.length });
}
