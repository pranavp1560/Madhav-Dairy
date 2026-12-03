import React, { useState, useEffect, useMemo } from 'react';
import { useDairy } from '../../context/DairyContext';
import { Modal } from '../common/Modal';
import { Layers, Calendar, Package, Sparkles, Check, Hash, AlertCircle, Plus, Trash2, Boxes } from 'lucide-react';
import { generateBatchNumber } from '../../utils/batchNumber';
import { addShelfLifeDays, getTodayDateString, calculateDaysRemaining } from '../../utils/dateUtils';

interface CreateBatchModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface RawMaterialUsageRow {
  rowId: string;
  materialId: string;
  qty: number;
}

export const CreateBatchModal: React.FC<CreateBatchModalProps> = ({ isOpen, onClose }) => {
  const { products, rawMaterials, createProductionBatch } = useDairy();

  const [productId, setProductId] = useState<string>(products[0]?.id || '');
  const [skuId, setSkuId] = useState<string>('');
  const [producedQty, setProducedQty] = useState<number>(200);
  const [productionDate, setProductionDate] = useState<string>(getTodayDateString());
  const [expiryDate, setExpiryDate] = useState<string>('');
  const [isManualOverride, setIsManualOverride] = useState<boolean>(false);
  const [notes, setNotes] = useState<string>('');
  const [validationError, setValidationError] = useState<string>('');
  const [rawMaterialRows, setRawMaterialRows] = useState<RawMaterialUsageRow[]>([]);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const selectedProduct = products.find(p => p.id === productId) || products[0];

  // Reset form state when modal opens
  useEffect(() => {
    if (isOpen) {
      if (!productId && products[0]?.id) {
        setProductId(products[0].id);
      }
      setRawMaterialRows([]);
      setValidationError('');
      setIsSubmitting(false);
    }
  }, [isOpen, products]);

  // Auto-sync SKU selection when product changes or on initial load
  useEffect(() => {
    if (selectedProduct?.skus && selectedProduct.skus.length > 0) {
      const defaultSku = selectedProduct.skus.find(s => s.isDefault) || selectedProduct.skus[0];
      setSkuId(defaultSku?.id || '');
    } else {
      setSkuId('');
    }
  }, [productId, selectedProduct]);

  const selectedSku = selectedProduct?.skus?.find(s => s.id === skuId) || selectedProduct?.skus?.[0];

  // Calendar-date calculation for default expiry
  useEffect(() => {
    if (selectedProduct && productionDate && !isManualOverride) {
      const calcExp = addShelfLifeDays(productionDate, selectedProduct.shelfLifeDays || 10);
      setExpiryDate(calcExp);
      setValidationError('');
    }
  }, [productId, productionDate, selectedProduct, isManualOverride]);

  const previewBatchNumber = generateBatchNumber(productionDate);

  const handleExpiryChange = (newVal: string) => {
    setExpiryDate(newVal);
    setIsManualOverride(true);

    if (newVal < productionDate) {
      setValidationError('Expiry date cannot precede production date.');
    } else {
      setValidationError('');
    }
  };

  const handleResetToStandard = () => {
    if (selectedProduct && productionDate) {
      const calcExp = addShelfLifeDays(productionDate, selectedProduct.shelfLifeDays || 10);
      setExpiryDate(calcExp);
      setIsManualOverride(false);
      setValidationError('');
    }
  };

  // Raw Material deduction helpers
  const handleAddRawMaterialRow = () => {
    const usedIds = new Set(rawMaterialRows.map(r => r.materialId));
    const preferred =
      rawMaterials.find(m => m.currentStock > 0 && !usedIds.has(m.id)) ||
      rawMaterials.find(m => !usedIds.has(m.id)) ||
      rawMaterials[0];
    if (!preferred) return;

    setRawMaterialRows(prev => [
      ...prev,
      {
        rowId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        materialId: preferred.id,
        qty: 0,
      },
    ]);
  };

  const handleUpdateRawMaterialRow = (rowId: string, field: 'materialId' | 'qty', val: string | number) => {
    setRawMaterialRows(prev =>
      prev.map(row => (row.rowId === rowId ? { ...row, [field]: val } : row))
    );
  };

  const handleRemoveRawMaterialRow = (rowId: string) => {
    setRawMaterialRows(prev => prev.filter(row => row.rowId !== rowId));
  };

  // Aggregate usage by materialId to validate stock cleanly
  const rawMaterialStockError = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const row of rawMaterialRows) {
      if (row.materialId && row.qty > 0) {
        totals[row.materialId] = (totals[row.materialId] || 0) + Number(row.qty);
      }
    }
    for (const [matId, totalQty] of Object.entries(totals)) {
      const mat = rawMaterials.find(m => m.id === matId);
      if (mat && totalQty > mat.currentStock) {
        return `Insufficient "${mat.name}": Requested ${totalQty} ${mat.unit}, Available ${mat.currentStock} ${mat.unit}.`;
      }
    }
    return '';
  }, [rawMaterialRows, rawMaterials]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productId || producedQty <= 0 || isSubmitting) return;

    if (expiryDate < productionDate) {
      setValidationError('Expiry date cannot be earlier than production date.');
      return;
    }

    if (rawMaterialStockError) {
      return;
    }

    const rawMaterialsUsed = rawMaterialRows
      .filter(r => r.materialId && Number(r.qty) > 0)
      .map(r => ({
        materialId: r.materialId,
        qty: Number(r.qty),
      }));

    const rmSummary = rawMaterialsUsed
      .map(r => {
        const mat = rawMaterials.find(m => m.id === r.materialId);
        return mat ? `${mat.name}: ${r.qty} ${mat.unit}` : '';
      })
      .filter(Boolean)
      .join(', ');

    const baseNotes = isManualOverride
      ? `${notes ? `${notes} | ` : ''}[Quality Audit: Expiry manually adjusted to ${expiryDate}]`
      : notes || `Batch created in Plant 1. Quality verified standard fat/SNF specs.`;

    const auditNotes = rmSummary ? `${baseNotes} | Raw Materials Used: ${rmSummary}` : baseNotes;

    setIsSubmitting(true);
    try {
      await createProductionBatch({
        productId,
        skuId: skuId || undefined,
        producedQty,
        productionDate,
        expiryDate,
        notes: auditNotes,
        rawMaterialsUsed,
      });
      onClose();
    } catch {
      // Toast is already displayed by DairyContext
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      title="Create Production Batch"
      subtitle="Generates a traceable batch record linked to stock, invoices and expiry monitoring"
      maxWidth="xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        {/* Product & SKU Selection (2 Separate Cascading Dropdowns) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* Step 1: Product Name */}
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              1. Dairy Product Name <span className="text-red-500">*</span>
            </label>
            {products.length === 0 ? (
              <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-xs">
                No products registered yet.
              </div>
            ) : (
              <select
                value={productId}
                onChange={e => {
                  setProductId(e.target.value);
                  setIsManualOverride(false);
                }}
                className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 font-medium focus:border-blue-600 focus:ring-2 focus:ring-blue-100 focus:bg-white focus:outline-none"
                required
              >
                {products.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.category && p.category !== 'All' ? `(${p.category})` : ''}
                  </option>
                ))}
              </select>
            )}
            <p className="text-[10px] text-slate-400 mt-1">
              Shelf Life: {selectedProduct?.shelfLifeDays || 10} days
            </p>
          </div>

          {/* Step 2: SKU / Variant */}
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              2. Product SKU / Variant <span className="text-red-500">*</span>
            </label>
            {selectedProduct?.skus && selectedProduct.skus.length > 0 ? (
              <select
                value={skuId}
                onChange={e => setSkuId(e.target.value)}
                className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 font-medium focus:border-blue-600 focus:ring-2 focus:ring-blue-100 focus:bg-white focus:outline-none"
                required
              >
                {selectedProduct.skus.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.variantName ? `${s.variantName} (${s.packSize})` : s.packSize} — ₹{s.mrp} MRP {s.skuCode ? `[${s.skuCode}]` : ''}
                  </option>
                ))}
              </select>
            ) : (
              <div className="px-3 py-2.5 bg-slate-100 border border-slate-200 rounded-xl text-xs text-slate-600 font-medium">
                Standard Packaging ({selectedProduct?.unit || 'Units'})
              </div>
            )}
            <p className="text-[10px] text-slate-400 mt-1">
              Selected Pack: {selectedSku ? (selectedSku.variantName ? `${selectedSku.variantName} (${selectedSku.packSize})` : selectedSku.packSize) : (selectedProduct?.unit || 'Standard')}
            </p>
          </div>
        </div>

        {/* Quantity & Production Date */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Quantity Produced (Units) <span className="text-red-500">*</span>
            </label>
            <input
              type="number"
              min="1"
              value={producedQty}
              onChange={e => setProducedQty(parseInt(e.target.value) || 0)}
              className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 font-mono-numbers font-bold focus:border-blue-600 focus:ring-2 focus:ring-blue-100 focus:bg-white focus:outline-none"
              required
            />
            <p className="text-[10px] text-slate-400 mt-1">
              Unit packaging: {selectedSku ? (selectedSku.variantName ? `${selectedSku.variantName} (${selectedSku.packSize})` : selectedSku.packSize) : selectedProduct?.unit}
            </p>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Production Date <span className="text-red-500">*</span>
            </label>
            <input
              type="date"
              value={productionDate}
              onChange={e => {
                setProductionDate(e.target.value);
                if (!isManualOverride && selectedProduct) {
                  setExpiryDate(addShelfLifeDays(e.target.value, selectedProduct.shelfLifeDays || 10));
                }
              }}
              className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-100 focus:bg-white focus:outline-none"
              required
            />
          </div>
        </div>

        {/* Expiry Date */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block font-bold text-slate-700">
              Expiry Date <span className="text-red-500">*</span>
            </label>
            <div className="flex items-center gap-2">
              {isManualOverride ? (
                <button
                  type="button"
                  onClick={handleResetToStandard}
                  className="text-[10px] text-blue-600 font-bold hover:underline"
                >
                  Reset to {selectedProduct?.shelfLifeDays}-Day Standard
                </button>
              ) : (
                <span className="text-[10px] text-emerald-700 font-bold">
                  Standard {selectedProduct?.shelfLifeDays}-Day Shelf Life
                </span>
              )}
            </div>
          </div>
          <input
            type="date"
            value={expiryDate}
            onChange={e => handleExpiryChange(e.target.value)}
            className={`w-full px-3 py-2.5 bg-slate-50 border rounded-xl text-xs text-slate-900 focus:outline-none font-bold ${
              validationError
                ? 'border-red-500 focus:ring-2 focus:ring-red-100'
                : isManualOverride
                ? 'border-amber-400 bg-amber-50/30 text-amber-900 focus:border-amber-600 focus:ring-2 focus:ring-amber-100'
                : 'border-slate-200 focus:border-blue-600 focus:ring-2 focus:ring-blue-100 text-slate-900'
            }`}
            required
          />
          {validationError && (
            <p className="text-[10px] text-red-600 font-semibold mt-1 flex items-center gap-1">
              <AlertCircle className="w-3 h-3" /> {validationError}
            </p>
          )}
          {isManualOverride && !validationError && (
            <p className="text-[10px] text-amber-700 font-medium mt-1">
              Manual date override active ({calculateDaysRemaining(expiryDate, productionDate)} days shelf life). Will be recorded in batch audit logs.
            </p>
          )}
        </div>

        {/* Simple Raw Materials Used & Auto-Deduction */}
        <div className="p-3.5 bg-amber-50/50 border border-amber-200 rounded-xl space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Boxes className="w-4 h-4 text-amber-700" />
              <span className="font-bold text-slate-800">Raw Materials Used (Optional)</span>
            </div>
            {rawMaterials.length > 0 && (
              <button
                type="button"
                onClick={handleAddRawMaterialRow}
                className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] inline-flex items-center gap-1 transition-colors"
              >
                <Plus className="w-3 h-3" />
                <span>Add Raw Material</span>
              </button>
            )}
          </div>

          {rawMaterialRows.length === 0 ? (
            <p className="text-[11px] text-slate-500">
              Click <strong>+ Add Raw Material</strong> to select ingredients used for this batch and automatically deduct them from raw material stock.
            </p>
          ) : (
            <div className="space-y-2">
              {rawMaterialRows.map(row => {
                const mat = rawMaterials.find(m => m.id === row.materialId);
                const avail = mat?.currentStock || 0;
                const remaining = avail - Number(row.qty || 0);
                const isOver = Number(row.qty || 0) > avail;

                return (
                  <div
                    key={row.rowId}
                    className="p-2.5 bg-white border border-amber-200 rounded-xl grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                  >
                    <div className="sm:col-span-6">
                      <select
                        value={row.materialId}
                        onChange={e => handleUpdateRawMaterialRow(row.rowId, 'materialId', e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 focus:border-amber-500 focus:outline-none"
                      >
                        {rawMaterials.map(m => (
                          <option key={m.id} value={m.id}>
                            {m.name} — Avail: {m.currentStock.toLocaleString()} {m.unit}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-3 flex items-center gap-1">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        placeholder="Qty"
                        value={row.qty || ''}
                        onChange={e => handleUpdateRawMaterialRow(row.rowId, 'qty', parseFloat(e.target.value) || 0)}
                        className={`w-full px-2.5 py-1.5 bg-slate-50 border rounded-lg text-xs font-mono-numbers font-bold focus:outline-none ${
                          isOver ? 'border-red-500 text-red-700 bg-red-50/40' : 'border-slate-200 text-slate-900 focus:border-amber-500'
                        }`}
                      />
                      <span className="text-[10px] font-semibold text-slate-500 shrink-0">
                        {mat?.unit || ''}
                      </span>
                    </div>

                    <div className="sm:col-span-2 text-right font-mono-numbers text-[10px]">
                      {mat && (
                        <span className={isOver ? 'text-red-600 font-bold' : 'text-emerald-700 font-semibold'}>
                          {isOver ? `Short: ${Math.abs(remaining).toLocaleString()}` : `Left: ${remaining.toLocaleString()}`}
                        </span>
                      )}
                    </div>

                    <div className="sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleRemoveRawMaterialRow(row.rowId)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                        title="Remove material"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {rawMaterialStockError && (
                <p className="text-[11px] text-red-600 font-bold flex items-center gap-1 pt-0.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{rawMaterialStockError}</span>
                </p>
              )}
            </div>
          )}
        </div>

        {/* Batch Notes */}
        <div>
          <label className="block font-bold text-slate-700 mb-1">
            Batch Manufacturing Notes & Milk Source
          </label>
          <textarea
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="e.g. Morning lot from Shirwal collection center. FAT: 6.5%, SNF: 9.1%. Sealed at 4°C."
            rows={2}
            className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-100 focus:bg-white focus:outline-none"
          />
        </div>

        {/* Live Batch Preview Card */}
        <div className="bg-gradient-to-br from-blue-50/70 via-white to-sky-50/30 p-4 rounded-2xl border-2 border-blue-200 shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-blue-900 bg-blue-100/80 px-2.5 py-0.5 rounded-md border border-blue-200 flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-blue-600" />
              Batch Traceability Preview
            </span>
            <span className="text-xs font-mono-numbers font-black text-white bg-blue-600 px-2.5 py-0.5 rounded-md shadow-xs">
              ID: {previewBatchNumber}
            </span>
          </div>

          <div className="pt-2 border-t border-slate-200 grid grid-cols-2 gap-2 text-xs">
            <div>
              <p className="text-[10px] text-slate-500">Product & Quantity:</p>
              <p className="font-bold text-slate-900 text-sm">
                {selectedProduct?.name} — {producedQty} {selectedProduct?.unit}
              </p>
            </div>
            <div>
              <p className="text-[10px] text-slate-500">Traceability Timeline:</p>
              <p className="text-[11px] font-semibold text-slate-700">
                Prod: <strong className="text-slate-900">{productionDate}</strong> &bull; Exp:{' '}
                <strong className={isManualOverride ? 'text-amber-800' : 'text-slate-900'}>{expiryDate}</strong>
              </p>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 bg-slate-100 rounded-xl disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting || products.length === 0 || Boolean(validationError) || Boolean(rawMaterialStockError)}
            className="px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 active:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-xl shadow-xs flex items-center gap-1.5"
          >
            <Check className="w-4 h-4" />
            <span>{isSubmitting ? 'Creating Batch...' : 'Create Batch'}</span>
          </button>
        </div>
      </form>
    </Modal>
  );
};
