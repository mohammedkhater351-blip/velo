import type { Request, Response } from "express";
import { z } from "zod";
import * as XLSX from "xlsx";
import * as db from "./db";
import { getClientIp, getUserAgent } from "./_core/security";
import { sdk } from "./_core/sdk";

const filterSchema = z.object({
  from: z.string().date().optional(),
  to: z.string().date().optional(),
  status: z.enum(["new", "confirmed", "preparing", "shipped", "delivered", "cancelled"]).optional(),
  city: z.string().trim().min(1).max(120).optional(),
  paymentMethod: z.enum(["cod", "vodafone_cash", "instapay"]).optional(),
});

const paymentLabels: Record<string, string> = {
  cod: "الدفع عند الاستلام | Cash on Delivery",
  vodafone_cash: "فودافون كاش | Vodafone Cash",
  instapay: "إنستاباي | InstaPay",
};

const statusLabels: Record<string, string> = {
  new: "جديد | New",
  confirmed: "مؤكد | Confirmed",
  preparing: "قيد التجهيز | Preparing",
  shipped: "تم الشحن | Shipped",
  delivered: "تم التسليم | Delivered",
  cancelled: "ملغي | Cancelled",
};

function safeCell(value: unknown): string | number | Date {
  if (value instanceof Date || typeof value === "number") return value;
  const text = String(value ?? "");
  return /^(?:=|\+|-|@)/.test(text) ? `'${text}` : text;
}

function toStartOfDay(value?: string) {
  return value ? new Date(`${value}T00:00:00.000Z`) : undefined;
}

function toEndOfDay(value?: string) {
  return value ? new Date(`${value}T23:59:59.999Z`) : undefined;
}

export async function exportOrdersXlsx(req: Request, res: Response) {
  let user;
  try {
    user = await sdk.authenticateRequest(req);
  } catch {
    res.status(401).json({ error: "Authentication required" });
    return;
  }

  if (user.role !== "staff" && user.role !== "admin") {
    await db.createAuditLog({
      actorUserId: user.id,
      action: "orders.export",
      entityType: "orders",
      outcome: "denied",
      details: JSON.stringify({ reason: "insufficient_role" }),
      ipAddress: getClientIp(req),
      userAgent: getUserAgent(req),
    });
    res.status(403).json({ error: "Insufficient permissions" });
    return;
  }

  const parsed = filterSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid report filters" });
    return;
  }

  const filters = parsed.data;
  const grouped = await db.listOrdersForReport({
    from: toStartOfDay(filters.from),
    to: toEndOfDay(filters.to),
    status: filters.status,
    city: filters.city,
    paymentMethod: filters.paymentMethod,
  });

  const rows = grouped.map(({ order, items }) => ({
    "رقم الطلب | Order number": safeCell(order.orderNumber),
    "تاريخ الطلب | Order date": order.createdAt,
    "اسم العميل | Customer name": safeCell(order.customerName),
    "رقم الهاتف | Phone": safeCell(order.customerPhone),
    "العنوان | Address": safeCell(order.address),
    "المدينة | City": safeCell(order.city),
    "المنتجات والكميات | Products & quantities": safeCell(
      items.map(item => `${item.productName} × ${item.quantity}`).join("؛ "),
    ),
    "الإجمالي قبل الشحن | Subtotal (EGP)": order.subtotal,
    "رسوم الشحن | Shipping fee (EGP)": order.shippingFee,
    "الإجمالي النهائي | Total (EGP)": order.total,
    "طريقة الدفع | Payment method": paymentLabels[order.paymentMethod] ?? safeCell(order.paymentMethod),
    "حالة الطلب | Status": statusLabels[order.status] ?? safeCell(order.status),
  }));

  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.json_to_sheet(rows);
  worksheet["!cols"] = [
    { wch: 22 }, { wch: 22 }, { wch: 24 }, { wch: 18 }, { wch: 40 }, { wch: 18 },
    { wch: 42 }, { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 34 }, { wch: 24 },
  ];
  worksheet["!freeze"] = { xSplit: 0, ySplit: 1 };
  XLSX.utils.book_append_sheet(workbook, worksheet, "Orders | الطلبات");

  const summary = XLSX.utils.aoa_to_sheet([
    ["Velo — تقرير الطلبات | Orders report"],
    ["عدد الطلبات | Orders count", rows.length],
    ["من تاريخ | From", filters.from ?? "كل التواريخ | All dates"],
    ["إلى تاريخ | To", filters.to ?? "كل التواريخ | All dates"],
    ["الحالة | Status", filters.status ? statusLabels[filters.status] : "كل الحالات | All statuses"],
    ["المدينة | City", filters.city ?? "كل المدن | All cities"],
    ["طريقة الدفع | Payment", filters.paymentMethod ? paymentLabels[filters.paymentMethod] : "كل الطرق | All methods"],
    ["العملة | Currency", "EGP — جنيه مصري"],
  ]);
  summary["!cols"] = [{ wch: 32 }, { wch: 42 }];
  XLSX.utils.book_append_sheet(workbook, summary, "Summary | الملخص");

  const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
  const dateStamp = new Date().toISOString().slice(0, 10);
  res.status(200);
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="velo-orders-${dateStamp}.xlsx"`);
  res.setHeader("Content-Length", buffer.length);
  res.setHeader("Cache-Control", "private, no-store");
  res.end(buffer);

  await db.createAuditLog({
    actorUserId: user.id,
    action: "orders.export",
    entityType: "orders",
    outcome: "success",
    details: JSON.stringify({ rowCount: rows.length, filters }),
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
  });
}
