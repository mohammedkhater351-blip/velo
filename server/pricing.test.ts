import { describe, expect, it } from "vitest";
import { PRICE_LIST, WHOLESALE_THRESHOLD, priceForLine } from "./catalog";

describe("wholesale pricing", () => {
  const caseSku = "DEMO-ACC-001";
  const prices = PRICE_LIST[caseSku];

  it("keeps the retail price below the threshold", () => {
    const line = priceForLine({ sku: caseSku, quantity: WHOLESALE_THRESHOLD - 1, unitPrice: prices.retailPrice });
    expect(line).toEqual({ unitPrice: prices.retailPrice, priceTier: "retail" });
  });

  it("switches the line to the wholesale price at the threshold", () => {
    const line = priceForLine({ sku: caseSku, quantity: WHOLESALE_THRESHOLD, unitPrice: prices.retailPrice });
    expect(line.priceTier).toBe("wholesale");
    expect(line.unitPrice).toBe(prices.wholesalePrice);
    expect(line.unitPrice).toBeLessThan(prices.retailPrice);
  });

  it("charges the wholesale price even when a higher price was sent", () => {
    const line = priceForLine({ sku: caseSku, quantity: WHOLESALE_THRESHOLD, unitPrice: 999 });
    expect(line).toEqual({ unitPrice: prices.wholesalePrice, priceTier: "wholesale" });
  });

  it("leaves a SKU that is not on the price list at the price it was given", () => {
    expect(priceForLine({ sku: "OFF-LIST-001", quantity: 40, unitPrice: 999 })).toEqual({ unitPrice: 999, priceTier: "retail" });
  });

  it("has a wholesale price below retail for every catalogue product", () => {
    for (const [sku, entry] of Object.entries(PRICE_LIST)) {
      expect(entry.wholesalePrice, sku).toBeGreaterThan(0);
      expect(entry.wholesalePrice, sku).toBeLessThan(entry.retailPrice);
    }
  });
});
