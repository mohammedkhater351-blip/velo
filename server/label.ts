import type { Express, Request, Response } from "express";
import bwipjs from "bwip-js/node";
import { recordPrintEvent, getOrderLabel } from "./operations";
import { sdk } from "./_core/sdk";

const paperSizes: Record<string, { label: string; css: string }> = {
  a6: { label: "A6", css: "105mm 148mm" },
  "10x15": { label: "10 × 15 cm", css: "100mm 150mm" },
  "4x6": { label: "4 × 6 in", css: "4in 6in" },
};

const paymentLabels: Record<string, string> = {
  cod: "Cash on Delivery",
  credit_card: "Credit Card",
  vodafone_cash: "Vodafone Cash",
  instapay: "InstaPay",
};

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function getPaperSize(value: unknown) {
  return typeof value === "string" && paperSizes[value] ? paperSizes[value] : paperSizes.a6;
}

export function registerLabelRoutes(app: Express) {
  app.get("/api/internal/orders/:orderId/label", async (req: Request, res: Response) => {
    let user;
    try {
      user = await sdk.authenticateRequest(req);
    } catch {
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    if (!["staff", "leader", "admin"].includes(user.role)) {
      res.status(403).json({ error: "Internal role required" });
      return;
    }

    const orderId = Number(req.params.orderId);
    if (!Number.isInteger(orderId) || orderId < 1) {
      res.status(400).json({ error: "Invalid order id" });
      return;
    }

    const data = await getOrderLabel(orderId);
    if (!data) {
      res.status(404).json({ error: "Order not found" });
      return;
    }
    if (data.order.status === "waiting_customer") {
      res.status(409).json({ error: "Waiting for Customer Data" });
      return;
    }
    if (data.order.status !== "done") {
      res.status(409).json({ error: "Order must be Done before printing" });
      return;
    }

    const paper = getPaperSize(req.query.paperSize);
    const printType = req.query.reprint === "1" ? "reprint" : "initial";
    const barcode = await bwipjs.toBuffer({
      bcid: "code128",
      text: data.order.orderNumber,
      scale: 3,
      height: 12,
      includetext: true,
      textxalign: "center",
    });
    const barcodeData = `data:image/png;base64,${barcode.toString("base64")}`;
    await recordPrintEvent({ orderId, paperSize: paper.label, printType, createdBy: user.id });

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "private, no-store");
    res.send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Velo Shipping Label — ${escapeHtml(data.order.orderNumber)}</title>
<style>
@page{size:${paper.css};margin:0}*{box-sizing:border-box}body{margin:0;background:#fff;font-family:Arial,sans-serif;color:#10243a}.label{width:100%;min-height:100%;padding:8mm;display:flex;flex-direction:column;gap:5mm}.brand{font-size:26px;font-weight:800;letter-spacing:1px;border-bottom:2px solid #10243a;padding-bottom:3mm}.meta{display:grid;grid-template-columns:1fr 1fr;gap:3mm}.meta div{border:1px solid #dbe2ea;padding:3mm}.k{font-size:10px;text-transform:uppercase;color:#64748b;display:block;margin-bottom:1mm}.v{font-size:15px;font-weight:700;display:block;overflow-wrap:anywhere}.customer{border:2px solid #10243a;padding:4mm}.customer .v{font-size:19px}.address{font-size:14px;line-height:1.5;margin-top:2mm}.barcode{width:100%;height:auto;max-height:34mm;object-fit:contain}.items{border-collapse:collapse;width:100%;font-size:12px}.items th,.items td{border-bottom:1px solid #dbe2ea;text-align:left;padding:2mm}.items th{font-size:10px;text-transform:uppercase;color:#64748b}.pay{margin-top:auto;border-top:2px solid #10243a;padding-top:3mm;font-size:14px;font-weight:700}@media print{body{background:#fff}.label{min-height:100vh}}
</style></head><body><main class="label">
<div class="brand">Velo Shipping</div>
<div class="meta"><div><span class="k">Order Number</span><span class="v">${escapeHtml(data.order.orderNumber)}</span></div><div><span class="k">Payment</span><span class="v">${escapeHtml(paymentLabels[data.order.paymentMethod] ?? data.order.paymentMethod)}</span></div></div>
<section class="customer"><span class="k">Customer</span><span class="v">${escapeHtml(data.order.customerName)}</span><div class="address">${escapeHtml(data.order.customerPhone)}<br>${escapeHtml(data.order.address)}<br>${escapeHtml(data.order.city)}</div></section>
<img class="barcode" src="${barcodeData}" alt="Order barcode">
<table class="items"><thead><tr><th>SKU</th><th>Product</th><th>Qty</th></tr></thead><tbody>${data.items.map(item => `<tr><td>${escapeHtml(item.sku)}</td><td>${escapeHtml(item.productName)}</td><td>${item.quantity}</td></tr>`).join("")}</tbody></table>
<div class="pay">Velo Order • ${printType === "reprint" ? "Reprint" : "Original Print"} • ${escapeHtml(paper.label)}</div>
</main></body></html>`);
  });
}
