import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, CheckCircle2, Minus, Plus, ShoppingBag, Truck } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Cart = Record<string, number>;

export default function Shop() {
  const products = trpc.shop.products.useQuery();
  const checkout = trpc.shop.checkout.useMutation();

  const [cart, setCart] = useState<Cart>({});
  const [stage, setStage] = useState<"browse" | "checkout" | "done">("browse");
  const [form, setForm] = useState({ customerName: "", customerPhone: "", city: "", address: "", note: "" });
  const [error, setError] = useState<string | null>(null);
  const [placed, setPlaced] = useState<{ orderNumber: string; total: number } | null>(null);

  // The shop installs as its own app. While this page is open it points the
  // manifest, the home-screen icon and the title at the shop, so "Add to Home
  // Screen" here creates a second icon that opens /shop, not the system.
  useEffect(() => {
    const manifest = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    const appleIcon = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    const appleTitle = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
    const before = {
      manifest: manifest?.getAttribute("href") ?? null,
      appleIcon: appleIcon?.getAttribute("href") ?? null,
      appleTitle: appleTitle?.getAttribute("content") ?? null,
      title: document.title,
    };
    manifest?.setAttribute("href", "/manifest-shop.webmanifest");
    appleIcon?.setAttribute("href", "/icons/shop-180.png");
    appleTitle?.setAttribute("content", "متجر Premium");
    document.title = "متجر Premium";
    return () => {
      if (before.manifest) manifest?.setAttribute("href", before.manifest);
      if (before.appleIcon) appleIcon?.setAttribute("href", before.appleIcon);
      if (before.appleTitle) appleTitle?.setAttribute("content", before.appleTitle);
      document.title = before.title;
    };
  }, []);

  const list = products.data?.products ?? [];
  const shippingFee = products.data?.shippingFee ?? 0;
  const currency = products.data?.currency ?? "";
  const threshold = products.data?.wholesaleThreshold ?? 5;

  const lines = useMemo(
    () =>
      list
        .filter(product => (cart[product.sku] ?? 0) > 0)
        .map(product => {
          const quantity = cart[product.sku];
          const wholesale = quantity >= threshold;
          const unitPrice = wholesale ? product.wholesalePrice : product.retailPrice;
          return { ...product, quantity, unitPrice, priceTier: wholesale ? ("wholesale" as const) : ("retail" as const), lineTotal: unitPrice * quantity };
        }),
    [list, cart, threshold],
  );
  const wholesaleLines = lines.filter(line => line.priceTier === "wholesale");
  const subtotal = lines.reduce((sum, line) => sum + line.lineTotal, 0);
  const pieces = lines.reduce((sum, line) => sum + line.quantity, 0);
  const total = subtotal + (pieces ? shippingFee : 0);

  function add(sku: string, delta: number) {
    setError(null);
    setCart(current => {
      const next = { ...current };
      const value = (next[sku] ?? 0) + delta;
      if (value <= 0) delete next[sku];
      else next[sku] = Math.min(value, 50);
      return next;
    });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      const result = await checkout.mutateAsync({
        ...form,
        items: lines.map(line => ({ sku: line.sku, quantity: line.quantity })),
      });
      setPlaced({ orderNumber: result.orderNumber, total: result.total });
      setCart({});
      setStage("done");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "حصلت مشكلة، جرّب تاني");
    }
  }

  return (
    <div dir="rtl" className="relative isolate min-h-screen overflow-hidden bg-[#081825] pb-28 text-white">
      <div className="pointer-events-none fixed inset-0 -z-10 scale-[1.02] bg-cover bg-center blur-[3px]" style={{ backgroundImage: "url('/velo-background.webp')" }} />
      <div className="pointer-events-none fixed inset-0 -z-10 bg-[#081825]/70" />

      <header className="border-b border-white/15 bg-[#0b0f0d]/60 backdrop-blur-xl">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-4">
          <div className="grid size-11 place-items-center rounded-2xl bg-[#0b0f0d] text-xl font-black text-[#22c55e]">P</div>
          <div className="flex-1">
            <div className="text-lg font-black leading-5">متجر Premium</div>
            <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-white/60">Premium Store</div>
          </div>
          <div className="flex items-center gap-1.5 rounded-full border border-[#22c55e]/40 bg-[#22c55e]/15 px-3 py-1.5 text-[11px] font-bold text-[#22c55e]">
            <Truck className="size-3.5" /> توصيل لكل المحافظات
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4">
        {stage === "browse" && (
          <>
            <section className="pt-6">
              <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#22c55e]">منتجاتنا</div>
              <h1 className="mt-1 text-2xl font-black">إكسسوارات الموبايل</h1>
              <p className="mt-2 text-sm text-white/70">اختار اللي يعجبك، والدفع عند الاستلام.</p>
            </section>

            {products.isLoading && <p className="py-10 text-center text-sm text-white/70">بنجهّز المنتجات…</p>}

            <section className="mt-5 grid grid-cols-2 gap-3">
              {list.map(product => {
                const inCart = cart[product.sku] ?? 0;
                return (
                  <article key={product.sku} className="flex flex-col overflow-hidden rounded-2xl border border-white/25 bg-white/15 backdrop-blur-xl">
                    <div className="relative aspect-4/3 bg-white/10">
                      <img src="/placeholder-product.svg" alt="" className="size-full object-contain p-3 opacity-90" />
                      {product.badgeAr && (
                        <span className="absolute right-2 top-2 rounded-full bg-[#22c55e] px-2 py-0.5 text-[10px] font-black text-[#0b0f0d]">{product.badgeAr}</span>
                      )}
                    </div>
                    <div className="flex flex-1 flex-col gap-2 p-3">
                      <div className="text-sm font-black leading-5">{product.nameAr}</div>
                      <div className="line-clamp-2 text-[11px] leading-4 text-white/65">{product.descriptionAr}</div>
                      <div className="mt-auto flex items-center justify-between gap-2">
                        <div>
                          <div className="text-base font-black text-[#22c55e]">
                            {product.retailPrice} <span className="text-[11px] font-bold">{currency}</span>
                          </div>
                          <div className="text-[10px] font-bold text-white/60">جملة {product.wholesalePrice} {currency} من {threshold} قطع</div>
                        </div>
                        {!product.available ? (
                          <span className="text-[11px] font-bold text-white/60">خلص</span>
                        ) : inCart === 0 ? (
                          <Button size="sm" onClick={() => add(product.sku, 1)} className="h-8 rounded-lg bg-[#0b0f0d] px-3 text-xs font-bold hover:bg-[#1f2937]">
                            <Plus className="size-3.5" /> أضف
                          </Button>
                        ) : (
                          <div className="flex items-center gap-1 rounded-lg bg-[#0b0f0d] p-1">
                            <button type="button" aria-label="زيادة" onClick={() => add(product.sku, 1)} className="grid size-6 place-items-center rounded-md text-[#22c55e] hover:bg-white/10">
                              <Plus className="size-3.5" />
                            </button>
                            <span className="min-w-5 text-center text-xs font-black">{inCart}</span>
                            <button type="button" aria-label="تقليل" onClick={() => add(product.sku, -1)} className="grid size-6 place-items-center rounded-md text-white/80 hover:bg-white/10">
                              <Minus className="size-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </section>
          </>
        )}

        {stage === "checkout" && (
          <form onSubmit={submit} className="pt-6">
            <button type="button" onClick={() => setStage("browse")} className="mb-4 flex items-center gap-1 text-sm font-bold text-white/75">
              <ArrowLeft className="size-4 rotate-180" /> رجوع للمنتجات
            </button>

            <section className="rounded-2xl border border-white/25 bg-white/15 p-5 backdrop-blur-xl">
              <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#22c55e]">بيانات التوصيل</div>
              <h2 className="mt-1 text-xl font-black">فين نوصّل الطلب؟</h2>
              <div className="mt-4 space-y-3">
                <label className="block">
                  <span className="mb-1 block text-xs font-bold text-white/75">الاسم</span>
                  <Input value={form.customerName} onChange={e => setForm({ ...form, customerName: e.target.value })} placeholder="الاسم بالكامل" className="h-11 bg-white/15 text-white placeholder:text-white/40" />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-bold text-white/75">رقم الموبايل</span>
                  <Input value={form.customerPhone} onChange={e => setForm({ ...form, customerPhone: e.target.value })} placeholder="01xxxxxxxxx" inputMode="tel" className="h-11 bg-white/15 text-white placeholder:text-white/40" />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="mb-1 block text-xs font-bold text-white/75">المحافظة</span>
                    <Input value={form.city} onChange={e => setForm({ ...form, city: e.target.value })} placeholder="القاهرة" className="h-11 bg-white/15 text-white placeholder:text-white/40" />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-bold text-white/75">الدفع</span>
                    <div className="flex h-11 items-center rounded-md border border-white/25 bg-white/10 px-3 text-sm font-bold">عند الاستلام</div>
                  </label>
                </div>
                <label className="block">
                  <span className="mb-1 block text-xs font-bold text-white/75">العنوان</span>
                  <Input value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} placeholder="الشارع، المبنى، الدور" className="h-11 bg-white/15 text-white placeholder:text-white/40" />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-bold text-white/75">ملاحظات (اختياري)</span>
                  <Input value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} placeholder="أي تفاصيل تساعد المندوب" className="h-11 bg-white/15 text-white placeholder:text-white/40" />
                </label>
              </div>
            </section>

            <section className="mt-4 rounded-2xl border border-white/25 bg-white/15 p-5 backdrop-blur-xl">
              <h3 className="text-sm font-black">ملخص الطلب</h3>
              <ul className="mt-3 space-y-2">
                {lines.map(line => (
                  <li key={line.sku} className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-white/85">
                      {line.nameAr} <span className="text-white/55">× {line.quantity}</span>
                      {line.priceTier === "wholesale" && (
                        <span className="mr-1 inline-flex rounded-full bg-[#22c55e]/20 px-2 py-0.5 text-[10px] font-black text-[#22c55e]">سعر الجملة {line.unitPrice}</span>
                      )}
                    </span>
                    <span className="font-bold">{line.lineTotal} {currency}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 space-y-1 border-t border-white/20 pt-3 text-sm">
                <div className="flex justify-between text-white/75">
                  <span>المنتجات</span>
                  <span>{subtotal} {currency}</span>
                </div>
                <div className="flex justify-between text-white/75">
                  <span>الشحن</span>
                  <span>{shippingFee} {currency}</span>
                </div>
                <div className="flex justify-between pt-1 text-base font-black text-[#22c55e]">
                  <span>الإجمالي</span>
                  <span>{total} {currency}</span>
                </div>
              </div>
              {wholesaleLines.length > 0 && (
                <p className="mt-3 rounded-xl bg-[#22c55e]/15 px-3 py-2 text-[11px] font-bold text-[#22c55e]">
                  سعر الجملة مطبّق على {wholesaleLines.length} صنف: {threshold} قطع أو أكتر من نفس المنتج.
                </p>
              )}
            </section>

            {error && <p className="mt-4 rounded-xl border border-red-300/40 bg-red-500/15 px-4 py-3 text-sm font-bold text-red-100">{error}</p>}

            <Button type="submit" disabled={checkout.isPending || !lines.length} className="mt-4 h-12 w-full rounded-xl bg-[#0b0f0d] text-base font-black hover:bg-[#1f2937]">
              {checkout.isPending ? "بنثبّت الطلب…" : `تأكيد الطلب — ${total} ${currency}`}
            </Button>
          </form>
        )}

        {stage === "done" && placed && (
          <section className="pt-10 text-center">
            <div className="mx-auto grid size-16 place-items-center rounded-full bg-[#22c55e]/20 text-[#22c55e]">
              <CheckCircle2 className="size-9" />
            </div>
            <h2 className="mt-4 text-2xl font-black">تم استلام طلبك</h2>
            <p className="mt-2 text-sm text-white/75">هنكلمك على الرقم اللي كتبته لتأكيد التوصيل.</p>
            <div className="mx-auto mt-6 max-w-sm rounded-2xl border border-white/25 bg-white/15 p-5 backdrop-blur-xl">
              <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#22c55e]">رقم الطلب</div>
              <div className="mt-1 text-2xl font-black tracking-wide">{placed.orderNumber}</div>
              <div className="mt-3 text-sm text-white/75">الإجمالي {placed.total} {currency} — الدفع عند الاستلام</div>
            </div>
            <Button
              onClick={() => {
                setPlaced(null);
                setForm({ customerName: "", customerPhone: "", city: "", address: "", note: "" });
                setStage("browse");
              }}
              variant="outline"
              className="mt-6 rounded-xl border-white/40 bg-white/10 text-white hover:bg-white/20"
            >
              اطلب حاجة تانية
            </Button>
          </section>
        )}
      </main>

      {stage === "browse" && pieces > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-white/20 bg-[#0b0f0d]/90 backdrop-blur-xl">
          <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
            <div className="grid size-10 place-items-center rounded-xl bg-[#22c55e]/20 text-[#22c55e]">
              <ShoppingBag className="size-5" />
            </div>
            <div className="flex-1">
              <div className="text-xs font-bold text-white/70">السلة ({pieces})</div>
              <div className="text-base font-black">
                {subtotal} {currency}
                {wholesaleLines.length > 0 && <span className="mr-2 text-[10px] font-black text-[#22c55e]">سعر الجملة مطبّق</span>}
              </div>
            </div>
            <Button onClick={() => setStage("checkout")} className="h-11 rounded-xl bg-[#22c55e] px-5 font-black text-[#0b0f0d] hover:bg-[#22c55e]/90">
              إتمام الطلب
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
