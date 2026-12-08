import { describe, expect, it } from "vitest";
import { PRICE_LIST, WHOLESALE_THRESHOLD, priceForLine } from "./catalog";

describe("wholesale pricing", () => {
  const caseSku = "DEMO-ACC-001";
  const prices = PRICE_LIST[caseSku];

  it("keeps a B2C line at retail below the threshold", () => {
    const line = priceForLine({ sku: caseSku, quantity: WHOLESALE_THRESHOLD - 1, unitPrice: prices.retailPrice, orderType: "b2c" });
    expect(line).toEqual({ unitPrice: prices.retailPrice, priceTier: "retail", priceReason: "retail" });
  });

  it("switches a B2C line to wholesale at the threshold, because of the quantity", () => {
    const line = priceForLine({ sku: caseSku, quantity: WHOLESALE_THRESHOLD, unitPrice: prices.retailPrice, orderType: "b2c" });
    expect(line.priceTier).toBe("wholesale");
    expect(line.priceReason).toBe("quantity");
    expect(line.unitPrice).toBe(prices.wholesalePrice);
    expect(line.unitPrice).toBeLessThan(prices.retailPrice);
  });

  it("charges a B2B line at wholesale from the first piece, because of the type", () => {
    const line = priceForLine({ sku: caseSku, quantity: 1, unitPrice: prices.retailPrice, orderType: "b2b" });
    expect(line).toEqual({ unitPrice: prices.wholesalePrice, priceTier: "wholesale", priceReason: "type" });
  });

  it("charges wholesale on a B2B line even when a higher price was sent", () => {
    const line = priceForLine({ sku: caseSku, quantity: 1, unitPrice: 999, orderType: "b2b" });
    expect(line.unitPrice).toBe(prices.wholesalePrice);
  });

  it("leaves a SKU that is not on the price list at the price it was given, under either type", () => {
    expect(priceForLine({ sku: "OFF-LIST-001", quantity: 40, unitPrice: 999, orderType: "b2b" })).toEqual({ unitPrice: 999, priceTier: "retail", priceReason: "retail" });
    expect(priceForLine({ sku: "OFF-LIST-001", quantity: 1, unitPrice: 999, orderType: "b2c" })).toEqual({ unitPrice: 999, priceTier: "retail", priceReason: "retail" });
  });

  it("has a wholesale price below retail for every catalogue product", () => {
    for (const [sku, entry] of Object.entries(PRICE_LIST)) {
      expect(entry.wholesalePrice, sku).toBeGreaterThan(0);
      expect(entry.wholesalePrice, sku).toBeLessThan(entry.retailPrice);
    }
  });
});
