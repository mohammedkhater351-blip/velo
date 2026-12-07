import { and, desc, eq } from "drizzle-orm";
import { cycleCounts, inventoryItems } from "../drizzle/schema";
import { getDb } from "./db";

export async function listCycleCounts(limit=250) { const db=await getDb(); if(!db) return []; return db.select().from(cycleCounts).orderBy(desc(cycleCounts.updatedAt)).limit(Math.min(Math.max(limit,1),500)); }
export async function saveCycleCountStage(input:{itemCode:string; quantity:number; stage:"count"|"read_check"|"second_read_check"; performedBy:number}) {
 const db=await getDb(); if(!db) throw new Error("Database is not available");
 const inv=(await db.select().from(inventoryItems).where(eq(inventoryItems.sku,input.itemCode)).limit(1))[0];
 const byOzil=inv ? inv : (await db.select().from(inventoryItems).where(eq(inventoryItems.ozil,input.itemCode)).limit(1))[0];
 if(!byOzil) throw new Error("Item Code or Ozil not found in stock");
 const current=(await db.select().from(cycleCounts).where(and(eq(cycleCounts.itemCode,byOzil.sku),eq(cycleCounts.status,"open"))).orderBy(desc(cycleCounts.createdAt)).limit(1))[0];
 if(input.stage === "count") { const [r]=await db.insert(cycleCounts).values({itemCode:byOzil.sku,ozil:byOzil.ozil,productName:byOzil.productName,systemQuantity:byOzil.quantity,countQuantity:input.quantity,stage:"read_check",status:"open",performedBy:input.performedBy}); return {id:Number(r.insertId),status:"open" as const,nextStage:"read_check" as const}; }
 if(!current) throw new Error("Start with Count first");
 if(input.stage === "read_check") { await db.update(cycleCounts).set({readCheckQuantity:input.quantity,stage:"second_read_check"}).where(eq(cycleCounts.id,current.id)); return {id:current.id,status:"open" as const,nextStage:"second_read_check" as const}; }
 const status = current.countQuantity === input.quantity && current.readCheckQuantity === input.quantity && current.systemQuantity === input.quantity ? "completed" : "variance";
 await db.update(cycleCounts).set({secondReadCheckQuantity:input.quantity,stage:"completed",status}).where(eq(cycleCounts.id,current.id));
 return {id:current.id,status,nextStage:"completed" as const};
}
