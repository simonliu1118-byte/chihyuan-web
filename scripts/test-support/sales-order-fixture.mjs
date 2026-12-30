/** 銷售工單測試與畫面用的假資料（客戶、商品、ERP 單據）。 */
export function salesOrderSeed(sql) {
  const at = "2026-12-01T00:00:00.000Z", customer = sql.prepare("INSERT INTO customers(id,customer_no,short_name,erp_profile_json,created_at,updated_at) VALUES(?,?,?,?,?,?)");
  customer.run(1, "C001", "示範中醫診所", JSON.stringify({ fields: { 課稅別: "應稅外加" } }), at, at);
  customer.run(2, null, "還沒有代號的客戶", null, at, at);
  customer.run(3, "C003", "乙中醫診所", JSON.stringify({ fields: { 課稅別: "應稅內含" } }), at, at);
  const item = sql.prepare("INSERT INTO items(id,item_no,name,base_unit,erp_profile_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?)");
  item.run(1, "A001", "示範品甲", "盒", JSON.stringify({ fields: { 庫存數量: "10" } }), at, at);
  item.run(2, "A002", "示範品乙", "包", JSON.stringify({ fields: { 庫存數量: "20" } }), at, at);
  sql.prepare("INSERT INTO item_unit_conversions(item_id,from_unit,quantity,to_unit,sort_order) VALUES(2,'箱',100000,'包',0)").run();
}
const line = (seq, itemCode, itemName, quantity, giftQuantity, unit, unitPrice, amount, batch = "") => ({ seq, itemCode, itemName, specification: "", warehouse: "W1", quantity, unit, unitPrice, amount, giftType: "", giftQuantity, batch, note: "", sourceOrder: "" });
/** 和工單 A001 2 盒＋贈 1、A002 3 箱 相符的銷貨單。 */
export function erpOrder(orderNo, { prices = ["1,425", "100"], total = "3,150" } = {}) {
  return { orderNo, date: "2026/12/30", kind: "銷貨", customerCode: "C001", customerName: "示範中醫診所", salesperson: "合成同事", department: "", paymentTerm: "月結30天", taxType: "應稅外加", invoiceType: "三聯式", note: "", reason: "",
    totalQuantity: "5", amount: "3,000", tax: "150", total, lines: [line(1, "A001", "示範品甲", "2", "1", "盒", prices[0], "2,850", "L2601"), line(2, "A002", "示範品乙", "3", "0", "箱", prices[1], "300")] };
}
