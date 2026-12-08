import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import { ClipboardList, Loader2, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";

const statusStyles: Record<string, string> = {
  new: "bg-slate-100 text-slate-700",
  confirmed: "bg-blue-50 text-blue-700",
  preparing: "bg-indigo-50 text-indigo-700",
  picking: "bg-blue-50 text-blue-700",
  sorting: "bg-amber-50 text-amber-700",
  waiting_customer: "bg-violet-50 text-violet-700",
  shipped: "bg-cyan-50 text-cyan-700",
  delivered: "bg-emerald-50 text-emerald-700",
  done: "bg-emerald-50 text-emerald-700",
  missing: "bg-red-50 text-red-700",
  cancelled: "bg-slate-200 text-slate-600",
};

const paymentLabels: Record<string, string> = {
  cod: "Cash on delivery",
  credit_card: "Credit card",
  vodafone_cash: "Vodafone Cash",
  instapay: "InstaPay",
};

function StatusBadge({ value }: { value: string }) {
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ${statusStyles[value] ?? "bg-slate-100 text-slate-700"}`}>{value.replaceAll("_", " ")}</span>;
}

function formatDate(value: string | Date | null | undefined) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

type Line = { sku: string; quantity: string; unitPrice: string };

const emptyLine: Line = { sku: "", quantity: "1", unitPrice: "0" };

export default function OrdersView() {
  const utils = trpc.useUtils();
  const stock = trpc.operations.stockReport.useQuery();
  const priceList = trpc.operations.priceList.useQuery();
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<"all" | "b2c" | "b2b">("all");
  const [search, setSearch] = useState("");
  const orders = trpc.operations.orders.useQuery({ status: statusFilter === "all" ? undefined : (statusFilter as never), orderType: typeFilter === "all" ? undefined : typeFilter, search: search.trim() || undefined, limit: 100 });

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [orderType, setOrderType] = useState<"b2c" | "b2b">("b2c");
  const [paymentMethod, setPaymentMethod] = useState<"cod" | "credit_card" | "vodafone_cash" | "instapay">("cod");
  const [shippingFee, setShippingFee] = useState("0");
  const [lines, setLines] = useState<Line[]>([{ ...emptyLine }]);
  const [message, setMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const skuOptions = useMemo(
    () =>
      (stock.data ?? []).map(row => {
        const entry = priceList.data?.prices?.[row.item.sku];
        const prices = entry ? ` · retail ${entry.retailPrice} · wholesale ${entry.wholesalePrice} from ${priceList.data?.threshold ?? 5}` : "";
        return { sku: row.item.sku, label: `${row.item.sku} — ${row.item.productName} (${row.item.quantity} on hand${prices})`, productName: row.item.productName, quantity: row.item.quantity };
      }),
    [stock.data, priceList.data],
  );

  // The same rule the server applies, so the total on screen is the total that
  // gets saved.
  const threshold = priceList.data?.threshold ?? 5;
  // Mirrors priceForLine on the server: a B2B order is wholesale from the first
  // piece, a B2C order only when the line reaches the threshold.
  function tierFor(sku: string, quantity: number, orderType: "b2c" | "b2b") {
    const entry = priceList.data?.prices?.[sku];
    if (!entry) return null;
    if (orderType === "b2b") return { unitPrice: entry.wholesalePrice, retailPrice: entry.retailPrice, tier: "wholesale" as const, reason: "type" as const };
    return quantity >= threshold
      ? { unitPrice: entry.wholesalePrice, retailPrice: entry.retailPrice, tier: "wholesale" as const, reason: "quantity" as const }
      : { unitPrice: entry.retailPrice, retailPrice: entry.retailPrice, tier: "retail" as const, reason: "retail" as const };
  }

  const previewSubtotal = lines.reduce((sum, line) => {
    const quantity = Number(line.quantity) || 0;
    const typed = Number(line.unitPrice) || 0;
    const priced = tierFor(line.sku, quantity, orderType);
    return sum + quantity * (priced?.tier === "wholesale" ? priced.unitPrice : typed);
  }, 0);
  const previewTotal = previewSubtotal + (Number(shippingFee) || 0);

  const createOrder = trpc.operations.createOrder.useMutation({
    onSuccess: (result, variables) => {
      const created = (variables.orderType ?? "b2c").toUpperCase();
      const orderTypeUsed = variables.orderType ?? "b2c";
      const wholesale = (variables.items ?? []).filter(item => tierFor(item.sku, item.quantity, orderTypeUsed)?.tier === "wholesale").length;
      const why = orderTypeUsed === "b2b" ? "the order is B2B, so every line is wholesale" : `the line reached ${threshold} pieces`;
      const wholesaleNote = wholesale ? ` ${wholesale} line(s) at the wholesale price (${why}).` : "";
      setMessage({ kind: "success", text: `Order ${result.orderNumber} created as ${created}: ${result.items.length} line(s), total ${result.total}.${wholesaleNote} It is now "new" and waiting for a GL.` });
      setCustomerName("");
      setCustomerPhone("");
      setAddress("");
      setCity("");
      setShippingFee("0");
      setLines([{ ...emptyLine }]);
      void utils.operations.orders.invalidate();
      void utils.operations.overview.invalidate();
    },
    onError: error => setMessage({ kind: "error", text: error.message }),
  });

  const setOrderStatus = trpc.operations.setOrderStatus.useMutation({
    onSuccess: result => {
      setMessage({ kind: "success", text: `${result.orderNumber} moved from ${result.from} to ${result.to}.` });
      void utils.operations.orders.invalidate();
      void utils.operations.overview.invalidate();
      void utils.operations.readyOrders.invalidate();
    },
    onError: error => setMessage({ kind: "error", text: error.message }),
  });

  function updateLine(index: number, patch: Partial<Line>) {
    setLines(current => current.map((line, position) => (position === index ? { ...line, ...patch } : line)));
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const payloadLines = lines
      .filter(line => line.sku.trim())
      .map(line => ({ sku: line.sku.trim(), quantity: Math.trunc(Number(line.quantity) || 0), unitPrice: Math.trunc(Number(line.unitPrice) || 0) }));
    if (!payloadLines.length) {
      setMessage({ kind: "error", text: "Add at least one line and pick a SKU for it." });
      return;
    }
    createOrder.mutate({
      customerName,
      customerPhone,
      address,
      city,
      orderType,
      paymentMethod,
      shippingFee: Math.trunc(Number(shippingFee) || 0),
      items: payloadLines,
    });
  }

  return (
    <div className="space-y-6">
      {message && (
        <div className={`flex items-start justify-between gap-4 rounded-xl border px-4 py-3 text-sm font-semibold ${message.kind === "error" ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>
          <span>{message.text}</span>
          <button type="button" onClick={() => setMessage(null)} className="text-xs underline">
            dismiss
          </button>
        </div>
      )}

      <section className="rounded-2xl border border-white/25 bg-white/15 p-6 shadow-sm backdrop-blur-xl">
        <div className="mb-5">
          <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#22c55e]">Order intake</div>
          <h2 className="mt-1 text-2xl font-black">New Order</h2>
          <p className="mt-2 text-sm text-slate-200">Prices are whole currency units. The server recomputes the subtotal, the total and the order number.</p>
        </div>

        <form onSubmit={submit} className="space-y-5">
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-1 text-xs font-bold uppercase tracking-wide text-slate-300">
              Customer name
              <Input value={customerName} onChange={event => setCustomerName(event.target.value)} placeholder="Demo Customer" required />
            </label>
            <label className="space-y-1 text-xs font-bold uppercase tracking-wide text-slate-300">
              Phone
              <Input value={customerPhone} onChange={event => setCustomerPhone(event.target.value)} placeholder="01000000000" required />
            </label>
            <label className="space-y-1 text-xs font-bold uppercase tracking-wide text-slate-300">
              City
              <Input value={city} onChange={event => setCity(event.target.value)} placeholder="Cairo" required />
            </label>
            <label className="space-y-1 text-xs font-bold uppercase tracking-wide text-slate-300">
              Shipping fee
              <Input type="number" min="0" value={shippingFee} onChange={event => setShippingFee(event.target.value)} />
            </label>
          </div>
          <label className="block space-y-1 text-xs font-bold uppercase tracking-wide text-slate-300">
            Address
            <Input value={address} onChange={event => setAddress(event.target.value)} placeholder="Street, building, floor" required />
          </label>

          <div className="grid gap-3 md:grid-cols-2">
            <label className="space-y-1 text-xs font-bold uppercase tracking-wide text-slate-300">
              Order type
              <select value={orderType} onChange={event => setOrderType(event.target.value as "b2c" | "b2b")} className="h-10 w-full rounded-md border border-white/25 bg-white/15 px-3 text-sm backdrop-blur-xl">
                <option value="b2c">B2C — a customer</option>
                <option value="b2b">B2B — a business client</option>
              </select>
              {orderType === "b2b" && <span className="mt-1 block text-[11px] font-bold normal-case tracking-normal text-emerald-700">B2B order: every line is charged the wholesale price, whatever the quantity.</span>}
            </label>
            <label className="space-y-1 text-xs font-bold uppercase tracking-wide text-slate-300">
              Payment method
              <select value={paymentMethod} onChange={event => setPaymentMethod(event.target.value as typeof paymentMethod)} className="h-10 w-full rounded-md border border-white/25 bg-white/15 px-3 text-sm backdrop-blur-xl">
                {Object.entries(paymentLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold uppercase tracking-wide text-slate-300">Items</div>
              <Button type="button" variant="outline" className="h-8 rounded-lg text-xs" onClick={() => setLines(current => [...current, { ...emptyLine }])}>
                <Plus className="mr-1 size-3.5" /> Add line
              </Button>
            </div>
            {lines.map((line, index) => {
              const quantity = Math.trunc(Number(line.quantity) || 0);
              const priced = tierFor(line.sku, quantity, orderType);
              return (
                <div key={index} className="space-y-1">
                  <div className="grid gap-2 md:grid-cols-[1fr_110px_130px_auto]">
                    <select value={line.sku} onChange={event => updateLine(index, { sku: event.target.value })} className="h-10 w-full rounded-md border border-white/25 bg-white/15 px-3 text-sm backdrop-blur-xl">
                      <option value="">Pick a SKU from inventory…</option>
                      {skuOptions.map(option => (
                        <option key={option.sku} value={option.sku}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    <Input type="number" min="1" value={line.quantity} onChange={event => updateLine(index, { quantity: event.target.value })} aria-label="Quantity" />
                    <Input type="number" min="0" value={line.unitPrice} onChange={event => updateLine(index, { unitPrice: event.target.value })} aria-label="Unit price" />
                    <Button type="button" variant="outline" className="h-10 rounded-lg" onClick={() => setLines(current => (current.length === 1 ? [{ ...emptyLine }] : current.filter((_, position) => position !== index)))} aria-label="Remove line">
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                  {priced?.tier === "wholesale" && (
                    <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-800">
                      {priced.reason === "type"
                        ? `B2B order: this line is charged the wholesale price, ${priced.unitPrice} each instead of ${priced.retailPrice}, because the order type is B2B and not because of the quantity. This line totals ${quantity * priced.unitPrice}.`
                        : `Wholesale price applies: ${threshold}+ pieces of ${line.sku.trim()} are charged ${priced.unitPrice} each instead of ${priced.retailPrice}. This line totals ${quantity * priced.unitPrice}.`}
                    </p>
                  )}
                </div>
              );
            })}
            <p className="text-xs text-slate-300">Quantity, then unit price. The SKU list comes from inventory, so every line points at a real item.</p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/20 pt-4">
            <div className="text-sm font-bold">
              Subtotal <span className="font-mono text-[#22c55e]">{previewSubtotal}</span> + shipping <span className="font-mono text-[#22c55e]">{Number(shippingFee) || 0}</span> = total <span className="font-mono text-[#22c55e]">{previewTotal}</span>
            </div>
            <Button type="submit" disabled={createOrder.isPending} className="rounded-xl bg-[#0b0f0d] hover:bg-[#1f2937]">
              {createOrder.isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : <ClipboardList className="mr-2 size-4" />}
              Create order
            </Button>
          </div>
        </form>
      </section>

      <section className="rounded-2xl border border-white/25 bg-white/15 p-6 shadow-sm backdrop-blur-xl">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-black">Orders</h2>
            <p className="mt-1 text-sm text-slate-200">{orders.data?.length ?? 0} shown. Status changes are limited to the moves the warehouse allows.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input value={search} onChange={event => setSearch(event.target.value)} placeholder="Order number, name or phone" className="h-9 w-56 rounded-lg text-xs" />
            <select value={statusFilter} onChange={event => setStatusFilter(event.target.value)} className="h-9 rounded-lg border border-white/25 bg-white/15 px-3 text-xs font-bold backdrop-blur-xl">
              <option value="all">All statuses</option>
              {Object.keys(statusStyles).map(value => (
                <option key={value} value={value}>
                  {value.replaceAll("_", " ")}
                </option>
              ))}
            </select>
            <select value={typeFilter} onChange={event => setTypeFilter(event.target.value as "all" | "b2c" | "b2b")} className="h-9 rounded-lg border border-white/25 bg-white/15 px-3 text-xs font-bold backdrop-blur-xl">
              <option value="all">All types</option>
              <option value="b2c">B2C — a customer</option>
              <option value="b2b">B2B — a business client</option>
            </select>
          </div>
        </div>

        {orders.isLoading ? (
          <div className="grid place-items-center py-12">
            <Loader2 className="size-5 animate-spin text-[#22c55e]" />
          </div>
        ) : orders.data?.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-left text-sm">
              <thead>
                <tr className="border-b text-[11px] uppercase tracking-wider text-slate-300">
                  <th className="pb-3">Order</th>
                  <th className="pb-3">Type</th>
                  <th className="pb-3">Customer</th>
                  <th className="pb-3">City</th>
                  <th className="pb-3">Pieces</th>
                  <th className="pb-3">Total</th>
                  <th className="pb-3">Payment</th>
                  <th className="pb-3">Status</th>
                  <th className="pb-3">Created</th>
                  <th className="pb-3">Move to</th>
                </tr>
              </thead>
              <tbody>
                {orders.data.map(order => {
                  const next = order.status === "new" ? ["confirmed", "cancelled"] : order.status === "confirmed" ? ["cancelled"] : order.status === "done" ? ["shipped"] : order.status === "shipped" ? ["delivered"] : [];
                  return (
                    <tr key={order.id} className="border-b last:border-0">
                      <td className="py-4 font-mono font-bold">{order.orderNumber}</td>
                      <td className="py-4">
                        <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-black ${order.orderType === "b2b" ? "bg-blue-50 text-blue-700" : "bg-emerald-50 text-emerald-700"}`}>{order.orderType === "b2b" ? "B2B" : "B2C"}</span>
                      </td>
                      <td className="py-4">
                        <div className="font-bold">{order.customerName}</div>
                        <div className="font-mono text-xs text-slate-300">{order.customerPhone}</div>
                      </td>
                      <td className="py-4">{order.city}</td>
                      <td className="py-4">{order.totalUnits}</td>
                      <td className="py-4 font-mono">
                        {order.total}
                        {order.wholesaleLines > 0 && (
                          <div className="mt-1">
                            <span className="inline-flex rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-black text-emerald-800">wholesale price</span>
                          </div>
                        )}
                      </td>
                      <td className="py-4 text-xs">{paymentLabels[order.paymentMethod] ?? order.paymentMethod}</td>
                      <td className="py-4">
                        <StatusBadge value={order.status} />
                      </td>
                      <td className="py-4 text-slate-200">{formatDate(order.createdAt)}</td>
                      <td className="py-4">
                        {next.length ? (
                          <select
                            value=""
                            onChange={event => event.target.value && setOrderStatus.mutate({ orderId: order.id, status: event.target.value as never })}
                            className="h-8 rounded-lg border border-white/25 bg-white/15 px-2 text-xs font-bold backdrop-blur-xl"
                          >
                            <option value="">choose…</option>
                            {next.map(value => (
                              <option key={value} value={value}>
                                {value}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-xs text-slate-300">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="py-10 text-center">
            <ClipboardList className="mx-auto size-9 text-slate-300" />
            <h3 className="mt-4 font-bold text-slate-700">No orders yet</h3>
            <p className="mt-1 text-sm text-slate-300">Create one above and it will show up here as "new".</p>
          </div>
        )}
      </section>
    </div>
  );
}
