import type { Request, Response } from "express";
import * as XLSX from "xlsx";
import { createAuditLog } from "./db";
import { listLocationReport, listStockReport } from "./inbound";
import { sdk } from "./_core/sdk";

function safeCell(value: unknown): string | number | Date {
  if (value instanceof Date || typeof value === "number") return value;
  const text = String(value ?? "");
  return /^(?:=|\+|-|@)/.test(text) ? `'${text}` : text;
}

export async function exportStockXlsx(req: Request, res: Response) {
  let user;
  try { user = await sdk.authenticateRequest(req); } catch { res.status(401).json({ error: "Authentication required" }); return; }
  if (!["staff", "leader", "admin"].includes(user.role)) { res.status(403).json({ error: "Insufficient permissions" }); return; }
  const rows = (await listStockReport()).map(({ item, location }) => ({
    "Item Code": safeCell(item.sku),
    "Product Name": safeCell(item.productName),
    "Product Specifications": safeCell(item.productSpecifications),
    "Stock Location": safeCell(location?.code),
    "Available Quantity": item.quantity,
    "Received Quantity": item.receivedQuantity,
    "Current State": safeCell(item.currentState),
  }));
  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.json_to_sheet(rows);
  worksheet["!cols"] = [{ wch: 20 }, { wch: 34 }, { wch: 44 }, { wch: 22 }, { wch: 20 }, { wch: 20 }, { wch: 18 }];
  worksheet["!freeze"] = { xSplit: 0, ySplit: 1 };
  XLSX.utils.book_append_sheet(workbook, worksheet, "Stock");
  const summary = XLSX.utils.aoa_to_sheet([["Velo Stock Report"], ["Rows", rows.length], ["Generated", new Date()], ["Scope", "All stock locations"]]);
  summary["!cols"] = [{ wch: 28 }, { wch: 42 }];
  XLSX.utils.book_append_sheet(workbook, summary, "Summary");
  const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="velo-stock-${new Date().toISOString().slice(0, 10)}.xlsx"`);
  res.setHeader("Content-Length", buffer.length);
  res.setHeader("Cache-Control", "private, no-store");
  res.end(buffer);
  await createAuditLog({ actorUserId: user.id, action: "stock.export", entityType: "inventory", outcome: "success", details: JSON.stringify({ rowCount: rows.length }) });
}

export async function exportLocationsXlsx(req: Request, res: Response) {
  let user;
  try { user = await sdk.authenticateRequest(req); } catch { res.status(401).json({ error: "Authentication required" }); return; }
  if (!["staff", "leader", "admin"].includes(user.role)) { res.status(403).json({ error: "Insufficient permissions" }); return; }
  const rows = (await listLocationReport()).map(({ item, location }) => ({ "Stock Location": safeCell(location.code), "Item Code": safeCell(item.sku), "Product Name": safeCell(item.productName), "Available Quantity": item.quantity, "Current State": safeCell(item.currentState) }));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), "Locations");
  const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="velo-locations-${new Date().toISOString().slice(0, 10)}.xlsx"`);
  res.end(buffer);
  await createAuditLog({ actorUserId: user.id, action: "locations.export", entityType: "locations", outcome: "success", details: JSON.stringify({ rowCount: rows.length }) });
}
