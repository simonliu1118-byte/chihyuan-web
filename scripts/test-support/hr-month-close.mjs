/** Payroll confirmation needs the month closed; payroll-focused tests close every month for the seeded stores. */
export function closeAllHrMonths(f,stores=[1]){
  const insert=f.sql.prepare("INSERT OR IGNORE INTO hr_month_closes(store_id,month,closed_at,closed_by) VALUES(?,?,'2026-01-01T00:00:00Z',1)");
  for(const store of stores)for(let y=2025;y<=2027;y++)for(let m=1;m<=12;m++)insert.run(store,y+'-'+String(m).padStart(2,'0'));
}
