import { erpNumber } from "../../shared/erp-sales-links";
import type { SalesOrderItemInfo, SalesOrderLine, SalesOrderLineInput } from "../../shared/sales-work-order";
import { unitFactorToBase } from "../../shared/unit-conversion";
import { FinanceError as SalesOrderError } from "../finance/input";

type Row = { item_no: string; name: string; base_unit: string; stock: string | null; conversions: string };

/** 一次查完要用的品號：單位換算與昨晚從 ERP 同步的庫存。 */
export async function readOrderItems(db: D1Database, codes: readonly string[]): Promise<Map<string, SalesOrderItemInfo>> {
  const rows = (await db.prepare(`SELECT i.item_no,i.name,i.base_unit,i.erp_profile_json->>'$.fields."庫存數量"' stock,
      (SELECT json_group_array(json_array(c.from_unit,c.quantity,c.to_unit)) FROM (SELECT * FROM item_unit_conversions WHERE item_id=i.id ORDER BY sort_order,id) c) conversions
    FROM items i WHERE i.item_no IN (SELECT value FROM json_each(?)) AND i.erp_missing_since IS NULL`).bind(JSON.stringify([...new Set(codes)])).all<Row>()).results;
  return new Map(rows.map(row => {
    const edges = (JSON.parse(row.conversions) as [string, number, string][]).map(([fromUnit, quantityScaled4, toUnit]) => ({ fromUnit, quantityScaled4, toUnit }));
    const units = [...new Set([row.base_unit, ...edges.flatMap(edge => [edge.fromUnit, edge.toUnit])])].flatMap(unit => {
      if (unit === row.base_unit) return [{ value: unit, text: unit, factor: 1 }];
      try {
        const { numerator, denominator } = unitFactorToBase(row.base_unit, edges, unit), factor = Number(numerator) / Number(denominator);
        return [{ value: unit, text: `${unit}（${factor.toLocaleString("en-US", { maximumFractionDigits: 4 })}${row.base_unit}）`, factor }];
      } catch { return []; }
    });
    return [row.item_no, { itemNo: row.item_no, name: row.name, units, stock: row.stock?.trim() ? erpNumber(row.stock) : null }];
  }));
}

/** 補上品名與送出當時的庫存；同一個品號的數量合計超過庫存，那幾列都標不足。 */
export async function withItemInfo(db: D1Database, input: readonly SalesOrderLineInput[]): Promise<SalesOrderLine[]> {
  const items = await readOrderItems(db, input.map(line => line.itemNo)), needed = new Map<string, number>();
  const factors = input.map((line, index) => {
    const item = items.get(line.itemNo);
    if (!item) throw new SalesOrderError(`第 ${index + 1} 列：找不到品號 ${line.itemNo || "（空白）"}`);
    const unit = item.units.find(option => option.value === line.unit);
    if (!unit) throw new SalesOrderError(`第 ${index + 1} 列：${line.itemNo} 沒有「${line.unit}」這個單位`);
    needed.set(line.itemNo, (needed.get(line.itemNo) ?? 0) + (line.quantity + line.gift) * unit.factor);
    return unit.factor;
  });
  return input.map((line, index) => {
    const item = items.get(line.itemNo)!, factor = factors[index]!;
    return { itemNo: item.itemNo, name: item.name, quantity: line.quantity, gift: line.gift, unit: line.unit, price: line.price,
      stock: item.stock === null ? null : Number((item.stock / factor).toFixed(4)), short: item.stock !== null && needed.get(line.itemNo)! > item.stock + 1e-9 };
  });
}
