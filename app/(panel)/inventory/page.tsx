"use client";

import { type ReactNode, useState } from "react";
import { ChevronDown, Plus, Warehouse } from "lucide-react";
import { useConfirm } from "@/components/hsv/confirm-provider";
import { Chip, Drawer, EmptyState, ErrorBox, FieldError, FormAlert, LoadingRows, notify, PageHeader, Pager, SearchInput } from "@/components/hsv/ui";
import { useApi, useDebounced } from "@/hooks/use-api";
import { useRealtimeRefresh } from "@/hooks/use-realtime";
import { toApiError } from "@/lib/api/http";
import { stockReceiptApi } from "@/lib/api/services";
import { type StockReceipt, StockLotSource, type VariantCost } from "@/lib/api/types";
import { formatDateTime, formatVND } from "@/lib/hsv/format";
import type { FieldErrors } from "@/lib/hsv/validation";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 50;
const COST_COLS = "grid-cols-[minmax(0,2fr)_100px_110px_130px_130px_110px_120px]";
const LOT_COLS = "grid-cols-[minmax(0,1.6fr)_140px_120px_110px_130px]";
const RECEIPT_COLS = "grid-cols-[130px_minmax(0,2fr)_80px_110px_120px_minmax(0,1.2fr)_120px]";

const parseNumber = (v: string) => Number(v.replace(/[.,\s]/g, ""));

const LOT_SOURCE: Record<StockLotSource, string> = {
  [StockLotSource.Receipt]: "Phiếu nhập",
  [StockLotSource.Opening]: "Tồn ban đầu",
  [StockLotSource.Adjustment]: "Kiểm kê thừa",
  [StockLotSource.Return]: "Hàng hủy đơn trả về",
};

const money = (v: number | null | undefined) => (v === null || v === undefined ? "Chưa có" : formatVND(Math.round(v)));

type ReceiptKey = "variant" | "quantity" | "unitCost";

/** Nhập hàng (variant có sẵn, hoặc chọn trong drawer khi bấm nút ở đầu trang) hoặc sửa phiếu mới nhất (receipt). */
function ReceiptDrawer({
  variant: initialVariant,
  receipt,
  onClose,
  onSaved,
}: {
  variant?: VariantCost;
  receipt?: StockReceipt;
  onClose: () => void;
  onSaved: () => void;
}) {
  const picking = !initialVariant && !receipt;
  const [pickedId, setPickedId] = useState("");
  const [quantity, setQuantity] = useState(receipt ? String(receipt.quantity) : "");
  const [unitCost, setUnitCost] = useState(receipt ? String(receipt.unitCost) : "");
  const [note, setNote] = useState(receipt?.note ?? "");
  const [errors, setErrors] = useState<FieldErrors<ReceiptKey>>({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const options = useApi(() => stockReceiptApi.getVariantCosts({ maxResultCount: 100 }), [], picking);

  const variant = initialVariant ?? options.data?.items.find((v) => String(v.productVariantId) === pickedId);
  const productName = variant?.productName ?? receipt?.productName ?? "";
  const variantName = variant?.variantName ?? receipt?.variantName ?? "";
  const qty = parseNumber(quantity);
  const cost = parseNumber(unitCost);
  const valid = Number.isInteger(qty) && qty > 0 && Number.isFinite(cost) && cost >= 0 && unitCost.trim() !== "";

  const save = async () => {
    const e: FieldErrors<ReceiptKey> = {};
    if (!receipt && !variant) e.variant = "Chọn sản phẩm cần nhập";
    if (!Number.isInteger(qty) || qty <= 0 || qty > 1_000_000) e.quantity = "Số lượng nhập phải từ 1 đến 1.000.000";
    if (unitCost.trim() === "" || !Number.isFinite(cost) || cost < 0 || cost > 999_999_999) e.unitCost = "Giá nhập không hợp lệ";
    setErrors(e);
    setFormError("");
    if (Object.keys(e).length) return;

    setBusy(true);
    try {
      if (receipt) {
        await stockReceiptApi.update({ id: receipt.id, quantity: qty, unitCost: cost, note: note.trim() || undefined });
        notify("Đã sửa phiếu nhập; giá vốn của các đơn đã bán từ lô này đã được cập nhật");
      } else if (variant) {
        await stockReceiptApi.create({ productVariantId: variant.productVariantId, quantity: qty, unitCost: cost, note: note.trim() || undefined });
        notify(`Đã nhập ${qty} sản phẩm`);
      }
      onSaved();
      onClose();
    } catch (err) {
      const api = toApiError(err);
      const f = api.fieldErrors() as FieldErrors<ReceiptKey>;
      setErrors(f);
      if (!Object.keys(f).length) setFormError(api.message);
      setBusy(false);
    }
  };

  return (
    <Drawer
      open
      width={460}
      onClose={onClose}
      header={<p className="text-sm font-semibold">{receipt ? "Sửa phiếu nhập" : "Nhập hàng"}</p>}
      footer={
        <div className="flex w-full justify-end gap-2.5">
          <button onClick={onClose} className="hsv-btn-secondary">
            Hủy
          </button>
          <button onClick={save} disabled={busy} className="hsv-btn-primary">
            {busy ? "Đang lưu…" : receipt ? "Lưu thay đổi" : "Nhập hàng"}
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {picking && (
          <div>
            <label htmlFor="sr-variant" className="hsv-label">Sản phẩm / biến thể *</label>
            <select
              id="sr-variant"
              value={pickedId}
              onChange={(e) => setPickedId(e.target.value)}
              disabled={!options.data}
              className={cn("hsv-input", errors.variant && "hsv-input-error")}
            >
              <option value="">{options.data ? "— Chọn sản phẩm —" : options.error ? "Không tải được danh sách" : "Đang tải…"}</option>
              {options.data?.items.map((v) => (
                <option key={v.productVariantId} value={v.productVariantId}>
                  {v.productName} — {v.variantName} (tồn {v.stockQuantity})
                </option>
              ))}
            </select>
            <FieldError message={errors.variant} />
          </div>
        )}
        {(variant || receipt) && (
          <div className="rounded-lg bg-surface px-4 py-3 text-[13px]">
            <p className="font-semibold">{productName}</p>
            <p className="text-muted2">{variantName}</p>
            {variant && (
              <p className="mt-1.5 text-xs text-muted2">
                Tồn hiện tại: {variant.stockQuantity}
                {variant.lotCount ? ` (${variant.lotCount} lô)` : ""} · Giá bán: {formatVND(variant.salePrice)}
              </p>
            )}
          </div>
        )}
        <FormAlert message={formError} />
        <div>
          <label htmlFor="sr-qty" className="hsv-label">Số lượng nhập *</label>
          <input
            id="sr-qty"
            inputMode="numeric"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            placeholder="VD 20"
            className={cn("hsv-input", errors.quantity && "hsv-input-error")}
          />
          <FieldError message={errors.quantity} />
        </div>
        <div>
          <label htmlFor="sr-cost" className="hsv-label">Giá nhập / sản phẩm (VND) *</label>
          <input
            id="sr-cost"
            inputMode="numeric"
            value={unitCost}
            onChange={(e) => setUnitCost(e.target.value)}
            placeholder="VD 300000"
            className={cn("hsv-input", errors.unitCost && "hsv-input-error")}
          />
          <FieldError message={errors.unitCost} />
        </div>
        <div>
          <label htmlFor="sr-note" className="hsv-label">Ghi chú</label>
          <input
            id="sr-note"
            value={note}
            maxLength={500}
            onChange={(e) => setNote(e.target.value)}
            placeholder="VD: nhập từ làng nghề Thụy Ứng"
            className="hsv-input"
          />
        </div>
        {valid && (
          <div className="rounded-lg border border-line px-4 py-3 text-[13px]">
            <p>
              Thành tiền: <span className="font-semibold">{formatVND(qty * cost)}</span>
            </p>
            {variant && !receipt && (
              <>
                <p className="mt-1">
                  Lãi / sản phẩm của lô này với giá bán hiện tại:{" "}
                  <span className={cn("font-semibold", variant.salePrice - cost < 0 ? "text-danger" : "text-ok")}>
                    {formatVND(Math.round(variant.salePrice - cost))}
                  </span>
                </p>
                <p className="mt-1 text-xs text-muted2">
                  Hàng bán theo thứ tự lô cũ trước (nhập trước – xuất trước):
                  {variant.stockQuantity > 0
                    ? ` ${variant.stockQuantity} sản phẩm đang tồn sẽ bán hết trước, rồi mới tới lô này.`
                    : " kho đang hết hàng nên lô này bán ngay."}
                </p>
              </>
            )}
          </div>
        )}
      </div>
    </Drawer>
  );
}

/** Các lô còn hàng của một biến thể, theo thứ tự sẽ bán: lô cũ nhất trước (nhập trước – xuất trước). */
function LotsPanel({ variant, version }: { variant: VariantCost; version: number }) {
  const lots = useApi(() => stockReceiptApi.getLots(variant.productVariantId), [variant.productVariantId, version]);
  const items = lots.data?.items ?? [];
  return (
    <div className="border-b border-line-2 bg-surface-2 px-3 py-2.5 pl-6">
      {lots.error && !lots.data ? (
        <ErrorBox error={lots.error} onRetry={lots.reload} />
      ) : !lots.data ? (
        <LoadingRows rows={2} />
      ) : items.length === 0 ? (
        <p className="py-1 text-[13px] text-muted2">Hết hàng — chưa có lô nào còn trong kho.</p>
      ) : (
        <div className="rounded-lg border border-line bg-white">
          <div className={cn("grid gap-3 border-b border-line px-3 py-1.5 text-xs font-medium text-muted2", LOT_COLS)}>
            <span>Lô (bán theo thứ tự từ trên xuống)</span>
            <span>Vào kho</span>
            <span className="text-right">Giá vốn / sp</span>
            <span className="text-right">Còn / nhập</span>
            <span className="text-right">Giá trị còn lại</span>
          </div>
          {items.map((l, i) => (
            <div key={l.id} className={cn("grid items-center gap-3 border-b border-line-2 px-3 py-1.5 text-[13px] last:border-b-0", LOT_COLS)}>
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="truncate">
                  {LOT_SOURCE[l.source]}
                  {l.stockReceiptId ? ` #${l.stockReceiptId}` : ""}
                </span>
                {i === 0 && <span className="hsv-pill shrink-0 bg-surface-active px-1.5 py-0 text-[11px] text-ink-2">Bán tiếp theo</span>}
              </span>
              <span className="text-muted2">{formatDateTime(l.creationTime)}</span>
              <span className={cn("text-right", l.unitCost === null && "text-faint")}>{money(l.unitCost)}</span>
              <span className="text-right">
                {l.remainingQuantity} / {l.quantity}
              </span>
              <span className="text-right">{l.unitCost === null ? "—" : formatVND(Math.round(l.unitCost * l.remainingQuantity))}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** `tabs`: hai nút chuyển tab của trang, hiện chung thanh với ô tìm kiếm. */
function VariantCostsTab({ version, onChanged, tabs }: { version: number; onChanged: () => void; tabs: ReactNode }) {
  const [q, setQ] = useState("");
  const keyword = useDebounced(q.trim());
  const [page, setPage] = useState(1);
  const [receiving, setReceiving] = useState<VariantCost | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const list = useApi(
    () => stockReceiptApi.getVariantCosts({ keyword: keyword || undefined, skipCount: (page - 1) * PAGE_SIZE, maxResultCount: PAGE_SIZE }),
    [keyword, page, version]
  );
  const rows = list.data?.items ?? [];

  return (
    <div>
      <div className="hsv-toolbar">
        {tabs}
        <SearchInput
          value={q}
          onChange={(v) => {
            setQ(v);
            setPage(1);
          }}
          placeholder="Tìm theo tên sản phẩm"
          label="Tìm sản phẩm"
          className="ml-auto sm:max-w-[300px]"
        />
      </div>
      {list.error && !list.data ? (
        <ErrorBox error={list.error} onRetry={list.reload} />
      ) : (
        <div className={cn("overflow-x-auto", list.loading && list.data && "opacity-70")}>
          <div className="min-w-[900px]">
            <div className={cn("hsv-thead grid gap-3", COST_COLS)}>
              <span>Sản phẩm / biến thể ({list.data?.totalCount ?? "…"})</span>
              <span className="text-right">Tồn kho</span>
              <span className="text-right">Giá bán</span>
              <span className="text-right" title="Giá vốn của lô cũ nhất còn hàng — đơn tiếp theo lấy hàng từ lô này">
                Giá vốn bán tiếp
              </span>
              <span className="text-right">Giá trị tồn</span>
              <span className="text-right" title="Giá bán − giá vốn của lô bán tiếp theo">
                Lãi / sp
              </span>
              <span className="text-right">Thao tác</span>
            </div>
            {!list.data ? (
              <LoadingRows rows={6} />
            ) : rows.length === 0 ? (
              <EmptyState icon={Warehouse} title="Không có biến thể phù hợp" body={keyword ? "Thử đổi từ khóa tìm kiếm." : "Thêm sản phẩm trước rồi nhập hàng để tính giá vốn."} />
            ) : (
              rows.map((v) => {
                // Backend cũ chưa có giá vốn theo lô: dùng giá vốn bình quân như trước.
                const nextCost = v.nextUnitCost !== undefined ? v.nextUnitCost : v.averageCost;
                const unitProfit = nextCost === null ? null : v.salePrice - nextCost;
                const open = openId === v.productVariantId;
                return (
                  <div key={v.productVariantId}>
                    <div className={cn("hsv-trow grid items-center gap-3", COST_COLS)}>
                      <div className="min-w-0">
                        <p className="truncate font-medium">{v.productName}</p>
                        <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted2">
                          <span className="hsv-pill shrink-0 bg-surface-active px-1.5 py-0 text-[11px] text-ink-2">{v.variantName}</span>
                          {v.lastReceiptTime && <span className="truncate">nhập gần nhất {formatDateTime(v.lastReceiptTime)}</span>}
                        </p>
                      </div>
                      <span className="text-right">
                        <span className="block">{v.stockQuantity}</span>
                        {v.lotCount !== undefined && v.lotCount > 0 && (
                          <button
                            onClick={() => setOpenId(open ? null : v.productVariantId)}
                            aria-expanded={open}
                            className="inline-flex items-center gap-0.5 text-xs text-muted2 hover:text-ink"
                          >
                            {v.lotCount} lô
                            <ChevronDown className={cn("h-3 w-3 transition-transform", open && "rotate-180")} />
                          </button>
                        )}
                      </span>
                      <span className="text-right">{formatVND(v.salePrice)}</span>
                      <span className="text-right">
                        <span className={cn("block", nextCost === null && "text-faint")}>{money(nextCost)}</span>
                        {v.averageCost !== null && v.lotCount !== undefined && v.lotCount > 1 && (
                          <span className="block text-xs text-muted2" title="Giá vốn bình quân của toàn bộ hàng đang tồn">
                            BQ tồn {formatVND(Math.round(v.averageCost))}
                          </span>
                        )}
                      </span>
                      <span className="text-right">
                        <span className="block">{v.stockValue === null ? "—" : formatVND(Math.round(v.stockValue))}</span>
                        {!!v.uncostedQuantity && <span className="block text-xs text-warn">{v.uncostedQuantity} sp chưa có giá vốn</span>}
                      </span>
                      <span className={cn("text-right font-medium", unitProfit === null ? "text-faint" : unitProfit < 0 ? "text-danger" : "text-ok")}>
                        {unitProfit === null ? "—" : formatVND(Math.round(unitProfit))}
                      </span>
                      <span className="text-right">
                        <button onClick={() => setReceiving(v)} className="hsv-btn-secondary hsv-btn-sm">
                          <Plus className="h-3.5 w-3.5" />
                          Nhập hàng
                        </button>
                      </span>
                    </div>
                    {open && <LotsPanel variant={v} version={version} />}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
      <Pager page={page} total={list.data?.totalCount ?? 0} pageSize={PAGE_SIZE} onChange={setPage} />
      {receiving && <ReceiptDrawer variant={receiving} onClose={() => setReceiving(null)} onSaved={onChanged} />}
    </div>
  );
}

function ReceiptsTab({ version, onChanged, tabs }: { version: number; onChanged: () => void; tabs: ReactNode }) {
  const confirm = useConfirm();
  const [q, setQ] = useState("");
  const keyword = useDebounced(q.trim());
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<StockReceipt | null>(null);
  const list = useApi(
    () => stockReceiptApi.getAll({ keyword: keyword || undefined, skipCount: (page - 1) * PAGE_SIZE, maxResultCount: PAGE_SIZE }),
    [keyword, page, version]
  );
  const rows = list.data?.items ?? [];

  const onDelete = async (r: StockReceipt) => {
    const ok = await confirm({
      title: "Hủy phiếu nhập?",
      body: `${r.productName} (${r.variantName}): bỏ lô ${r.quantity} sản phẩm của phiếu khỏi kho. Chỉ hủy được khi chưa bán sản phẩm nào của lô; đã bán thì sửa số lượng thay vì hủy.`,
      okLabel: "Hủy phiếu",
      danger: true,
    });
    if (!ok) return;
    try {
      await stockReceiptApi.delete(r.id);
      notify("Đã hủy phiếu nhập");
      onChanged();
    } catch (e) {
      notify(toApiError(e).message);
    }
  };

  return (
    <div>
      <div className="hsv-toolbar">
        {tabs}
        <SearchInput
          value={q}
          onChange={(v) => {
            setQ(v);
            setPage(1);
          }}
          placeholder="Tìm theo tên sản phẩm"
          label="Tìm phiếu nhập"
          className="ml-auto sm:max-w-[300px]"
        />
      </div>
      {list.error && !list.data ? (
        <ErrorBox error={list.error} onRetry={list.reload} />
      ) : (
        <div className={cn("overflow-x-auto", list.loading && list.data && "opacity-70")}>
          <div className="min-w-[960px]">
            <div className={cn("hsv-thead grid gap-3", RECEIPT_COLS)}>
              <span>Ngày nhập</span>
              <span>Sản phẩm / biến thể ({list.data?.totalCount ?? "…"})</span>
              <span className="text-right">Số lượng</span>
              <span className="text-right">Giá nhập</span>
              <span className="text-right">Thành tiền</span>
              <span>Ghi chú</span>
              <span className="text-right">Thao tác</span>
            </div>
            {!list.data ? (
              <LoadingRows rows={6} />
            ) : rows.length === 0 ? (
              <EmptyState
                icon={Warehouse}
                title={keyword ? "Không có phiếu nhập phù hợp" : "Chưa có phiếu nhập nào"}
                body={keyword ? "Thử đổi từ khóa tìm kiếm." : "Bấm “Nhập hàng” để ghi nhận lô hàng đầu tiên và tính giá vốn."}
              />
            ) : (
              rows.map((r) => (
                <div key={r.id} className={cn("hsv-trow grid items-center gap-3", RECEIPT_COLS)}>
                  <span className="text-muted2">
                    {formatDateTime(r.creationTime)}
                    {r.lastModificationTime && <span className="block text-[11px] text-faint">đã sửa</span>}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-medium">{r.productName}</p>
                    <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted2">
                      <span className="hsv-pill shrink-0 bg-surface-active px-1.5 py-0 text-[11px] text-ink-2">{r.variantName}</span>
                      {r.creatorUserName && <span className="truncate">{r.creatorUserName}</span>}
                    </p>
                  </div>
                  <span className="text-right">{r.quantity}</span>
                  <span className="text-right">{formatVND(r.unitCost)}</span>
                  <span className="text-right font-medium">{formatVND(r.totalCost)}</span>
                  <span className="truncate text-xs text-muted2">{r.note || "—"}</span>
                  <div className="flex justify-end gap-3 whitespace-nowrap">
                    <button
                      onClick={() => setEditing(r)}
                      disabled={!r.canEdit}
                      title={r.canEdit ? undefined : "Chỉ sửa được phiếu nhập mới nhất của biến thể"}
                      className="hsv-link"
                    >
                      Sửa
                    </button>
                    <button
                      onClick={() => onDelete(r)}
                      disabled={!r.canEdit}
                      title={r.canEdit ? undefined : "Chỉ hủy được phiếu nhập mới nhất của biến thể"}
                      className="hsv-link-danger"
                    >
                      Hủy
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
      <Pager page={page} total={list.data?.totalCount ?? 0} pageSize={PAGE_SIZE} onChange={setPage} />
      {editing && <ReceiptDrawer receipt={editing} onClose={() => setEditing(null)} onSaved={onChanged} />}
    </div>
  );
}

export default function AdminInventory() {
  const [tab, setTab] = useState<"costs" | "receipts">("costs");
  const [receiving, setReceiving] = useState(false);
  // Tăng sau mỗi lần nhập / sửa / hủy để cả hai tab tải lại dữ liệu.
  const [version, setVersion] = useState(0);
  const bump = () => setVersion((v) => v + 1);
  useRealtimeRefresh(["StockChanged", "ProductChanged"], bump);

  const tabs = (
    <div className="flex flex-wrap gap-1">
      <Chip active={tab === "costs"} onClick={() => setTab("costs")}>
        Giá vốn & tồn kho
      </Chip>
      <Chip active={tab === "receipts"} onClick={() => setTab("receipts")}>
        Lịch sử nhập
      </Chip>
    </div>
  );

  return (
    <div>
      <PageHeader
        title="Nhập kho & giá vốn"
        subtitle="Mỗi phiếu nhập là một lô hàng theo giá nhập; bán hàng lấy từ lô cũ nhất trước (nhập trước – xuất trước) nên lợi nhuận mỗi đơn tính đúng giá nhập của chính số hàng đã bán."
        actions={
          <button onClick={() => setReceiving(true)} className="hsv-btn-primary">
            <Plus className="h-3.5 w-3.5" />
            Nhập hàng
          </button>
        }
      />
      {tab === "costs" ? <VariantCostsTab version={version} onChanged={bump} tabs={tabs} /> : <ReceiptsTab version={version} onChanged={bump} tabs={tabs} />}
      {receiving && <ReceiptDrawer onClose={() => setReceiving(false)} onSaved={bump} />}
    </div>
  );
}
