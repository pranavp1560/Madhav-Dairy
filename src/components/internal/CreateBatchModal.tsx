import React, { useState, useEffect, useMemo } from 'react';
import { useDairy } from '../../context/DairyContext';
import { Modal } from '../common/Modal';
import {
  Sparkles,
  Check,
  AlertCircle,
  Plus,
  Trash2,
  Boxes,
  Package,
  Scale,
  CheckCircle2
} from 'lucide-react';
import { generateBatchNumber } from '../../utils/batchNumber';
import { addShelfLifeDays, getTodayDateString, calculateDaysRemaining } from '../../utils/dateUtils';
import { getSkuWeightInKg } from '../../utils/weightCalculator';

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
  const [totalProductionQty, setTotalProductionQty] = useState<number>(50);
  const [totalProductionUnit, setTotalProductionUnit] = useState<'KG' | 'Litres'>('KG');
  // Map of skuId -> number of pouches/packs
  const [skuCounts, setSkuCounts] = useState<Record<string, number>>({});
  const [fallbackUnitsQty, setFallbackUnitsQty] = useState<number>(100);

  const [productionDate, setProductionDate] = useState<string>(getTodayDateString());
  const [expiryDate, setExpiryDate] = useState<string>('');
  const [isManualOverride, setIsManualOverride] = useState<boolean>(false);
  const [notes, setNotes] = useState<string>('');
  const [validationError, setValidationError] = useState<string>('');
  const [rawMaterialRows, setRawMaterialRows] = useState<RawMaterialUsageRow[]>([]);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const selectedProduct = products.find(p => p.id === productId) || products[0];
  const activeSkus = useMemo(() => {
    const skus = selectedProduct?.skus || [];
    const onlyActive = skus.filter(s => s.isActive !== false);
    return onlyActive.length > 0 ? onlyActive : skus;
  }, [selectedProduct]);

  // Detect default bulk unit (Litres vs KG) based on product/SKUs
  const detectBulkUnit = (prod: typeof selectedProduct): 'KG' | 'Litres' => {
    if (!prod) return 'KG';
    const text = `${prod.name} ${prod.unit} ${(prod.skus || []).map(s => `${s.packSize} ${s.unit || ''}`).join(' ')}`.toLowerCase();
    if (/\b(ml|l|ltr|litre|liter)\b/.test(text)) return 'Litres';
    return 'KG';
  };

  // Reset form state when modal opens
  useEffect(() => {
    if (isOpen) {
      const initialProd = products.find(p => p.id === productId) || products[0];
      if (!productId && initialProd?.id) {
        setProductId(initialProd.id);
      }
      setTotalProductionUnit(detectBulkUnit(initialProd));
      setSkuCounts({});
      setRawMaterialRows([]);
      setValidationError('');
      setIsSubmitting(false);
    }
  }, [isOpen, products]);

  // Reset SKU distribution counts & detect unit when product changes
  useEffect(() => {
    if (!selectedProduct) return;
    setTotalProductionUnit(detectBulkUnit(selectedProduct));
    setSkuCounts({});
  }, [productId]);

  // Calendar-date calculation for default expiry
  useEffect(() => {
    if (selectedProduct && productionDate && !isManualOverride) {
      const calcExp = addShelfLifeDays(productionDate, selectedProduct.shelfLifeDays || 10);
      setExpiryDate(calcExp);
      setValidationError('');
    }
  }, [productId, productionDate, selectedProduct, isManualOverride]);

  const previewBatchNumber = generateBatchNumber(productionDate);

  // Calculate distributed weight & total packs
  const distributionSummary = useMemo(() => {
    let totalWeight = 0;
    let totalPacks = 0;
    const activeItems: { skuId: string; label: string; count: number; unitWeight: number; rowWeight: number }[] = [];

    activeSkus.forEach(sku => {
      const count = Number(skuCounts[sku.id] || 0);
      const unitWeight = getSkuWeightInKg(sku);
      const rowWeight = Number((count * unitWeight).toFixed(3));
      if (count > 0) {
        totalWeight += rowWeight;
        totalPacks += count;
        activeItems.push({
          skuId: sku.id,
          label: sku.variantName || sku.packSize,
          count,
          unitWeight,
          rowWeight,
        });
      }
    });

    totalWeight = Number(totalWeight.toFixed(3));
    const remaining = Number(((totalProductionQty || 0) - totalWeight).toFixed(3));
    return { totalWeight, totalPacks, remaining, activeItems };
  }, [activeSkus, skuCounts, totalProductionQty]);

  const exceedsTotal =
    activeSkus.length > 0 &&
    totalProductionQty > 0 &&
    distributionSummary.totalWeight > totalProductionQty + 0.001;

  const handleSkuCountChange = (skuId: string, val: number) => {
    const clean = Math.max(0, Math.floor(val) || 0);
    setSkuCounts(prev => ({
      ...prev,
      [skuId]: clean,
    }));
  };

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

  const hasValidDistribution =
    activeSkus.length > 0 ? distributionSummary.totalPacks > 0 : fallbackUnitsQty > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productId || isSubmitting) return;

    if (expiryDate < productionDate) {
      setValidationError('Expiry date cannot be earlier than production date.');
      return;
    }

    if (!hasValidDistribution) {
      setValidationError('Please enter packet quantity for at least one packing size (SKU).');
      return;
    }

    if (exceedsTotal) {
      setValidationError(
        `Distributed quantity (${distributionSummary.totalWeight} ${totalProductionUnit}) exceeds total production (${totalProductionQty} ${totalProductionUnit}).`
      );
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
      if (activeSkus.length > 0) {
        await createProductionBatch({
          productId,
          totalProductionQty: totalProductionQty > 0 ? totalProductionQty : distributionSummary.totalWeight,
          totalProductionUnit,
          distributions: distributionSummary.activeItems.map(item => ({
            skuId: item.skuId,
            quantity: item.count,
          })),
          productionDate,
          expiryDate,
          notes: auditNotes,
          rawMaterialsUsed,
        });
      } else {
        await createProductionBatch({
          productId,
          producedQty: fallbackUnitsQty,
          productionDate,
          expiryDate,
          notes: auditNotes,
          rawMaterialsUsed,
        });
      }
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
      subtitle="Enter total production in KG/Litres and distribute across one or more packing sizes (SKUs)"
      maxWidth="2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        {/* Step 1 & 2: Product Name + Total Production (KG / Litres) */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-7">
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
                className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 font-semibold focus:border-blue-600 focus:ring-2 focus:ring-blue-100 focus:bg-white focus:outline-none"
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
              Shelf Life: {selectedProduct?.shelfLifeDays || 10} days &bull; {activeSkus.length} packing size(s) available
            </p>
          </div>

          <div className="sm:col-span-5">
            <label className="block font-bold text-slate-700 mb-1">
              2. Total Production ({totalProductionUnit}) <span className="text-red-500">*</span>
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={0}
                step="any"
                value={totalProductionQty || ''}
                onChange={e => setTotalProductionQty(parseFloat(e.target.value) || 0)}
                placeholder="e.g. 50"
                className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 font-mono-numbers font-bold focus:border-blue-600 focus:ring-2 focus:ring-blue-100 focus:bg-white focus:outline-none"
              />
              <select
                value={totalProductionUnit}
                onChange={e => setTotalProductionUnit(e.target.value as 'KG' | 'Litres')}
                className="px-2.5 py-2.5 bg-slate-100 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-blue-600"
              >
                <option value="KG">KG</option>
                <option value="Litres">Litres</option>
              </select>
            </div>
            <p className="text-[10px] text-slate-400 mt-1">
              e.g. 50 {totalProductionUnit} bulk batch to pack below
            </p>
          </div>
        </div>

        {/* Step 3: Multi-SKU Packing Distribution */}
        <div className="p-3.5 bg-blue-50/50 border border-blue-200 rounded-2xl space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Package className="w-4 h-4 text-blue-700" />
              <span className="font-bold text-slate-900">
                3. Packing Size Distribution (SKUs)
              </span>
            </div>

            {activeSkus.length > 0 && (
              <div className="flex items-center gap-2 text-[11px] font-mono-numbers">
                <span className="px-2 py-0.5 rounded-full bg-white border border-blue-200 font-bold text-blue-900">
                  Packed: {distributionSummary.totalWeight} {totalProductionUnit} ({distributionSummary.totalPacks} packs)
                </span>
                {totalProductionQty > 0 && (
                  distributionSummary.remaining === 0 ? (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      Exact Match
                    </span>
                  ) : exceedsTotal ? (
                    <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 border border-red-200 font-bold">
                      Exceeds by {Math.abs(distributionSummary.remaining)} {totalProductionUnit}
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 font-bold">
                      Remaining: {distributionSummary.remaining} {totalProductionUnit}
                    </span>
                  )
                )}
              </div>
            )}
          </div>

          {activeSkus.length === 0 ? (
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Quantity Produced (Units) <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                min="1"
                value={fallbackUnitsQty}
                onChange={e => setFallbackUnitsQty(parseInt(e.target.value) || 0)}
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold font-mono-numbers text-slate-900"
                required
              />
            </div>
          ) : (
            <div className="bg-white border border-blue-100 rounded-xl divide-y divide-slate-100 overflow-hidden">
              <div className="grid grid-cols-12 gap-2 px-3 py-2 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <div className="col-span-5">Packing Size (SKU)</div>
                <div className="col-span-4 text-center">Pouches / Packs</div>
                <div className="col-span-3 text-right">Weight ({totalProductionUnit})</div>
              </div>

              {activeSkus.map(sku => {
                const count = skuCounts[sku.id] || 0;
                const unitKg = getSkuWeightInKg(sku);
                const rowWeight = Number((count * unitKg).toFixed(3));
                const isSelected = count > 0;

                return (
                  <div
                    key={sku.id}
                    className={`grid grid-cols-12 gap-2 px-3 py-2 items-center transition-colors ${
                      isSelected ? 'bg-blue-50/40' : 'hover:bg-slate-50/60'
                    }`}
                  >
                    <div className="col-span-5">
                      <div className="font-bold text-slate-900 flex items-center gap-1.5">
                        <span>{sku.variantName || sku.packSize}</span>
                        {sku.skuCode && (
                          <span className="text-[10px] font-mono text-slate-400">[{sku.skuCode}]</span>
                        )}
                      </div>
                      <span className="text-[10px] text-slate-400">
                        {unitKg} {totalProductionUnit}/pack &bull; MRP ₹{sku.mrp}
                      </span>
                    </div>

                    <div className="col-span-4 flex items-center justify-center gap-1">
                      <input
                        type="number"
                        min={0}
                        step={1}
                        placeholder="0"
                        value={count || ''}
                        onChange={e => handleSkuCountChange(sku.id, parseInt(e.target.value, 10))}
                        className={`w-24 px-2.5 py-1.5 text-center border rounded-lg text-xs font-mono-numbers font-bold focus:outline-none ${
                          isSelected
                            ? 'bg-white border-blue-500 text-blue-900 ring-1 ring-blue-200'
                            : 'bg-slate-50 border-slate-200 text-slate-700 focus:bg-white focus:border-blue-500'
                        }`}
                      />
                    </div>

                    <div className="col-span-3 text-right font-mono-numbers">
                      <span className={`font-bold ${isSelected ? 'text-blue-700' : 'text-slate-400'}`}>
                        {rowWeight} {totalProductionUnit}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {exceedsTotal && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-red-50 border border-red-200 rounded-xl text-[11px] text-red-700 font-semibold">
              <span className="flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                Packed weight ({distributionSummary.totalWeight} {totalProductionUnit}) exceeds Total Production ({totalProductionQty} {totalProductionUnit}).
              </span>
              <button
                type="button"
                onClick={() => setTotalProductionQty(distributionSummary.totalWeight)}
                className="px-2 py-1 rounded bg-red-600 hover:bg-red-700 text-white text-[10px] font-bold"
              >
                Set Total = {distributionSummary.totalWeight} {totalProductionUnit}
              </button>
            </div>
          )}
        </div>

        {/* Production Date & Expiry Date */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-100 focus:bg-white focus:outline-none"
              required
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block font-bold text-slate-700">
                Expiry Date <span className="text-red-500">*</span>
              </label>
              <div>
                {isManualOverride ? (
                  <button
                    type="button"
                    onClick={handleResetToStandard}
                    className="text-[10px] text-blue-600 font-bold hover:underline"
                  >
                    Reset ({selectedProduct?.shelfLifeDays}d)
                  </button>
                ) : (
                  <span className="text-[10px] text-emerald-700 font-bold">
                    {selectedProduct?.shelfLifeDays}-Day Standard
                  </span>
                )}
              </div>
            </div>
            <input
              type="date"
              value={expiryDate}
              onChange={e => handleExpiryChange(e.target.value)}
              className={`w-full px-3 py-2 bg-slate-50 border rounded-xl text-xs text-slate-900 focus:outline-none font-bold ${
                validationError
                  ? 'border-red-500 focus:ring-2 focus:ring-red-100'
                  : isManualOverride
                  ? 'border-amber-400 bg-amber-50/30 text-amber-900 focus:border-amber-600 focus:ring-2 focus:ring-amber-100'
                  : 'border-slate-200 focus:border-blue-600 focus:ring-2 focus:ring-blue-100 text-slate-900'
              }`}
              required
            />
          </div>
        </div>

        {validationError && (
          <p className="text-[11px] text-red-600 font-semibold flex items-center gap-1">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" /> {validationError}
          </p>
        )}
        {isManualOverride && !validationError && (
          <p className="text-[10px] text-amber-700 font-medium">
            Manual date override active ({calculateDaysRemaining(expiryDate, productionDate)} days shelf life).
          </p>
        )}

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
        <div className="bg-gradient-to-br from-blue-50/70 via-white to-sky-50/30 p-3.5 rounded-2xl border-2 border-blue-200 shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-blue-900 bg-blue-100/80 px-2.5 py-0.5 rounded-md border border-blue-200 flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-blue-600" />
              Batch Distribution Preview
            </span>
            <span className="text-xs font-mono-numbers font-black text-white bg-blue-600 px-2.5 py-0.5 rounded-md shadow-xs">
              ID: {previewBatchNumber}
            </span>
          </div>

          <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <p className="font-bold text-slate-900">
                {selectedProduct?.name} — {totalProductionQty || distributionSummary.totalWeight} {totalProductionUnit}
              </p>
              {distributionSummary.activeItems.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {distributionSummary.activeItems.map(item => (
                    <span
                      key={item.skuId}
                      className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 text-[10px] font-bold font-mono-numbers"
                    >
                      {item.count} × {item.label} ({item.rowWeight} {totalProductionUnit})
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-400 mt-0.5">Enter pouch/pack quantities above to distribute batch</p>
              )}
            </div>
            <div className="text-right">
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
            disabled={
              isSubmitting ||
              products.length === 0 ||
              !hasValidDistribution ||
              exceedsTotal ||
              Boolean(validationError) ||
              Boolean(rawMaterialStockError)
            }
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
