import { jsPDF } from "jspdf";

export type Bill = {
  orderId: number; placedAt: string; restaurant: string; city: string; address: string | null;
  status: string; items: { name: string; price: number; quantity: number }[]; total: number;
};

// The built-in PDF fonts only cover basic Latin, so other characters are dropped and ₹ is written as Rs.
const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, " ").replace(/×/g, "x").replace(/[^\x20-\x7E]/g, "");
const rs = (n: number) => `Rs. ${n}`;

/** A narrow 80 mm receipt, like the order slip in the app. */
export function buildBill(bill: Bill) {
  const W = 80, M = 6, R = W - M;
  const measure = new jsPDF({ unit: "mm", format: [W, 300] });
  measure.setFont("courier", "normal").setFontSize(9);
  const lines = bill.items.map((i) => measure.splitTextToSize(plain(`${i.quantity} x ${i.name}`), 46) as string[]);
  const address = bill.address ? (measure.splitTextToSize(plain(bill.address), W - 2 * M) as string[]) : [];
  const height = 78 + lines.reduce((n, l) => n + 4.5 * l.length + 1, 0) + 4.5 * address.length;

  const doc = new jsPDF({ unit: "mm", format: [W, height] });
  doc.setFont("courier", "normal").setFontSize(9);
  let y = 12;
  const rule = () => { doc.setLineDashPattern([0.8, 0.8], 0).line(M, y, R, y); y += 5; };
  const row = (left: string, right: string) => { doc.text(left, M, y); doc.text(right, R, y, { align: "right" }); y += 4.5; };

  doc.setFont("courier", "bold").setFontSize(14).text("TWIGGY", W / 2, y, { align: "center" });
  y += 5;
  doc.setFontSize(9).text("ORDER BILL", W / 2, y, { align: "center" });
  doc.setFont("courier", "normal");
  y += 5; rule();
  row("Order", `#${bill.orderId}`);
  row("Date", plain(new Date(bill.placedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })));
  doc.text(plain(`From: ${bill.restaurant}`), M, y); y += 4.5;
  if (address.length) { doc.text("Deliver to:", M, y); y += 4.5; address.forEach((l) => { doc.text(l, M, y); y += 4.5; }); }
  y += 1; rule();
  bill.items.forEach((item, i) => {
    lines[i].forEach((l, n) => { doc.text(l, M, y); if (n === 0) doc.text(rs(item.price * item.quantity), R, y, { align: "right" }); y += 4.5; });
    y += 1;
  });
  rule();
  doc.setFont("courier", "bold").setFontSize(11);
  row("TOTAL", rs(bill.total));
  doc.setFont("courier", "normal").setFontSize(9);
  y += 4; rule();
  doc.text("Thank you for ordering with Twiggy.", W / 2, y, { align: "center" }); y += 4.5;
  doc.setFontSize(7).text("Amounts in Indian rupees. Not a tax invoice.", W / 2, y, { align: "center" });
  return doc;
}
