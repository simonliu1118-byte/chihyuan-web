/** 銀行簡稱（使用者 2026-12-29）：官方名稱照規則縮短，慣用名不同的才列在這裡；俗稱只用來搜尋。 */
const SHORT_NAMES: Record<string, string> = {
  "005": "土地銀行", "006": "合作金庫", "011": "上海商銀", "018": "農業金庫", "050": "臺灣企銀", "103": "新光銀行", "700": "郵局", "822": "中國信託",
};
const ALIASES: Record<string, string> = {
  "004": "台銀", "005": "土銀", "006": "合庫", "007": "一銀", "008": "華銀", "009": "彰銀", "011": "上海銀行", "012": "北富銀 富邦", "013": "國泰", "016": "高銀",
  "017": "兆豐", "050": "台企銀", "053": "中商銀", "103": "新光", "700": "中華郵政", "805": "遠銀 遠東商銀", "812": "台新", "822": "中信 中信銀", "824": "LINE Bank",
};
export function shortBankName(code: string, fullName: string): string {
  if (SHORT_NAMES[code]) return SHORT_NAMES[code];
  return fullName.trim().replace(/[（(][台臺]灣[)）]/, "").replace(/股份有限公司$/, "").replace(/票券金融$/, "票券")
    // 外商：國別與在台分行不顯示，例如「日商瑞穗銀行台北分行」。
    .replace(/^(?:.{1,3}?商)?(.+銀行)[台臺]北分行$/, "$1")
    .replace(/(?:國際)?商業(?:儲蓄)?銀行$/, "銀行").replace(/信用合作社$/, "信合社").replace(/([農漁]會)信用部$/, "$1");
}
const plain = (value: string) => value.normalize("NFKC").replaceAll("臺", "台").replace(/\s/g, "").toLowerCase();
/** 代碼、簡稱、官方名稱、俗稱都能搜尋；臺／台視為相同。 */
export function matchesBank(option: { code: string; name: string; fullName?: string }, query: string, isBank: boolean): boolean {
  const words = [option.code + option.name, option.name, option.fullName ?? "", ...(isBank ? [shortBankName(option.code, option.name), ...(ALIASES[option.code] ?? "").split(" ")] : [])];
  return words.some(word => plain(word).includes(plain(query)));
}
