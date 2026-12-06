import React, { useState, useEffect, useMemo } from 'react';
import { useDairy } from '../../context/DairyContext';
import { Modal } from '../common/Modal';
import { Batch, BatchStatus } from '../../types/dairy';
import { Button } from '../ui/Button';
import { addShelfLifeDays } from '../../utils/dateUtils';
import { getSkuWeightInKg } from '../../utils/weightCalculator';
import {
  AlertTriangle,
  Package,
  RotateCcw,
  CheckCircle2,
} from 'lucide-react';

interface EditBatchModalProps {
  isOpen: boolean;
  onClose: () => void;
  batch: Batch | null;
}

interface SkuRowEditState {
  batchId?: string;
  batchNumber?: string;
  skuId: string;
  label: string;
  skuCode?: string;
  unitWeight: number;
  producedQty: number;
  availableQty: number;
}

export const EditBatchModal: React.FC<EditBatchModalProps> = ({
  isOpen,
  onClose,
  batch,
}) => {
  const { products, batches, updateProductionBatchDistribution } = useDairy();

  const [batchNumber, setBatchNumber] = useState('');
  const [productionDate, setProductionDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [status, setStatus] = useState<BatchStatus>('active');
  const [notes, setNotes] = useState('');
  const [totalProductionQty, setTotalProductionQty] = useState<number>(0);
  const [totalProductionUnit, setTotalProductionUnit] = useState<'KG' | 'Litres'>('KG');
  const [skuRows, setSkuRows] = useState<SkuRowEditState[]>([]);
  const [fallbackProducedQty, setFallbackProducedQty] = useState<number>(0);
  const [fallbackAvailableQty, setFallbackAvailableQty] = useState<number>(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const matchedProduct = products.find(p => p.id === batch?.productId || p.name === batch?.productName);
  const productShelfLife = matchedProduct?.shelfLifeDays || 7;

  const detectBulkUnit = (prod: typeof matchedProduct): 'KG' | 'Litres' => {
    if (!prod) return 'KG';
    const text = `${prod.name} ${prod.unit} ${(prod.skus || []).map(s => `${s.packSize} ${s.unit || ''}`).join(' ')}`.toLowerCase();
    if (/\b(ml|l|ltr|litre|liter)\b/.test(text)) return 'Litres';
    return 'KG';
  };

  // Sibling batches belonging to the same production run (if grouped)
  const siblingBatches = useMemo(() => {
    if (!batch) return [];
    if (batch.productionRunId) {
      return batches.filter(b => b.productionRunId === batch.productionRunId);
    }
    return [batch];
  }, [batch, batches]);

  useEffect(() => {
    if (batch && isOpen) {
      const bulkUnit = detectBulkUnit(matchedProduct);
      setTotalProductionUnit(bulkUnit);
      setBatchNumber(batch.runNumber || batch.batchNumber);
      setProductionDate(batch.productionDate || '');
      setExpiryDate(batch.expiryDate || '');
      setStatus(batch.status || 'active');

      // Strip auto-added "Total Production: ..." prefix if present when showing notes
      const rawNotes = batch.notes || '';
      const totalMatch = rawNotes.match(/Total Production:\s*(\d+(?:\.\d+)?)\s*(KG|Litres)/i);
      const cleanedNotes = rawNotes.replace(/^Total Production:\s*\d+(?:\.\d+)?\s*(?:KG|Litres)\s*(?:\|\s*)?/i, '');
      setNotes(cleanedNotes);

      const productSkus = (matchedProduct?.skus || []).filter(s => s.isActive !== false || siblingBatches.some(sb => sb.skuId === s.id));

      if (productSkus.length > 0) {
        const rows: SkuRowEditState[] = productSkus.map(sku => {
          const existingBatch = siblingBatches.find(sb => sb.skuId === sku.id);
          return {
            batchId: existingBatch?.id,
            batchNumber: existingBatch?.batchNumber,
            skuId: sku.id,
            label: sku.variantName || sku.packSize,
            skuCode: sku.skuCode,
            unitWeight: getSkuWeightInKg(sku),
            producedQty: existingBatch ? existingBatch.producedQty : 0,
            availableQty: existingBatch ? existingBatch.availableQty : 0,
          };
        });
        setSkuRows(rows);

        const packedWeight = rows.reduce((sum, r) => sum + r.producedQty * r.unitWeight, 0);
        setTotalProductionQty(totalMatch ? parseFloat(totalMatch[1]) : Number(packedWeight.toFixed(3)));
        if (totalMatch && (totalMatch[2].toLowerCase() === 'litres' || totalMatch[2].toLowerCase() === 'kg')) {
          setTotalProductionUnit(totalMatch[2].toLowerCase() === 'litres' ? 'Litres' : 'KG');
        }
      } else {
        setSkuRows([]);
        setFallbackProducedQty(batch.producedQty || 0);
        setFallbackAvailableQty(batch.availableQty || 0);
        setTotalProductionQty(batch.producedQty || 0);
      }

      setErrorMsg(null);
    }
  }, [batch, isOpen, siblingBatches.length]);

  const packedSummary = useMemo(() => {
    let totalWeight = 0;
    let totalProducedPacks = 0;
    let totalAvailablePacks = 0;

    skuRows.forEach(r => {
      totalWeight += r.producedQty * r.unitWeight;
      totalProducedPacks += r.producedQty;
      totalAvailablePacks += r.availableQty;
    });

    totalWeight = Number(totalWeight.toFixed(3));
    const remaining = Number(((totalProductionQty || 0) - totalWeight).toFixed(3));
    return { totalWeight, totalProducedPacks, totalAvailablePacks, remaining };
  }, [skuRows, totalProductionQty]);

  if (!batch) return null;

  const isMultiBatchRun = siblingBatches.length > 1 || skuRows.filter(r => r.batchId || r.producedQty > 0).length > 1;

  const handleSkuFieldChange = (skuId: string, field: 'producedQty' | 'availableQty', val: number) => {
    const clean = Math.max(0, parseFloat(String(val)) || 0);
    setSkuRows(prev =>
      prev.map(row => {
        if (row.skuId !== skuId) return row;
        if (field === 'producedQty') {
          // If newly added SKU (no existing batchId), auto-sync availableQty = producedQty
          if (!row.batchId) {
            return { ...row, producedQty: clean, availableQty: clean };
          }
          // For existing batch, adjust availableQty proportionally if available wasn't manually diverged or clamp
          const diff = clean - row.producedQty;
          const nextAvail = Math.max(0, Math.min(clean, row.availableQty + diff));
          return { ...row, producedQty: clean, availableQty: nextAvail };
        }
        return { ...row, availableQty: clean };
      })
    );
  };

  const handleRecalculateExpiry = () => {
    if (productionDate) {
      const calcExp = addShelfLifeDays(productionDate, productShelfLife);
      setExpiryDate(calcExp);
      setErrorMsg(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!batchNumber.trim()) {
      setErrorMsg('Batch number is required.');
      return;
    }

    if (!productionDate || !expiryDate) {
      setErrorMsg('Production date and expiry date are required.');
      return;
    }

    if (expiryDate < productionDate) {
      setErrorMsg('Expiry date cannot precede the production date.');
      return;
    }

    if (skuRows.length > 0) {
      const activeRows = skuRows.filter(r => r.batchId || r.producedQty > 0);
      if (activeRows.length === 0) {
        setErrorMsg('At least one packing size (SKU) must have produced quantity > 0.');
        return;
      }

      for (const r of activeRows) {
        if (r.availableQty > r.producedQty) {
          setErrorMsg(`Available stock (${r.availableQty}) for ${r.label} cannot exceed produced quantity (${r.producedQty}).`);
          return;
        }
      }

      if (totalProductionQty > 0 && packedSummary.totalWeight > totalProductionQty + 0.001) {
        setErrorMsg(`Packed weight (${packedSummary.totalWeight} ${totalProductionUnit}) exceeds Total Production (${totalProductionQty} ${totalProductionUnit}).`);
        return;
      }

      const finalTotal = totalProductionQty > 0 ? totalProductionQty : packedSummary.totalWeight;
      const finalNotes = finalTotal > 0
        ? `Total Production: ${finalTotal} ${totalProductionUnit}${notes.trim() ? ` | ${notes.trim()}` : ''}`
        : notes.trim() || undefined;

      setIsSubmitting(true);
      try {
        await updateProductionBatchDistribution({
          primaryBatchId: batch.id,
          productId: batch.productId,
          productionRunId: batch.productionRunId,
          baseBatchNumber: batchNumber.trim().toUpperCase(),
          productionDate,
          expiryDate,
          status,
          notes: finalNotes,
          skuUpdates: activeRows.map(r => ({
            batchId: r.batchId,
            batchNumber: r.batchId ? (activeRows.length === 1 ? batchNumber.trim().toUpperCase() : r.batchNumber) : undefined,
            skuId: r.skuId,
            producedQty: Number(r.producedQty),
            availableQty: Number(r.availableQty),
          })),
        });
        onClose();
      } catch (err: any) {
        setErrorMsg(err.message || 'Failed to update batch distribution.');
      } finally {
        setIsSubmitting(false);
      }
    } else {
      if (fallbackAvailableQty > fallbackProducedQty) {
        setErrorMsg(`Available stock (${fallbackAvailableQty}) cannot exceed produced quantity (${fallbackProducedQty}).`);
        return;
      }
      setIsSubmitting(true);
      try {
        await updateProductionBatchDistribution({
          primaryBatchId: batch.id,
          productId: batch.productId,
          productionRunId: batch.productionRunId,
          baseBatchNumber: batchNumber.trim().toUpperCase(),
          productionDate,
          expiryDate,
          status,
          notes: notes.trim() || undefined,
          skuUpdates: batch.skuId
            ? [{
                batchId: batch.id,
                batchNumber: batchNumber.trim().toUpperCase(),
                skuId: batch.skuId,
                producedQty: Number(fallbackProducedQty),
                availableQty: Number(fallbackAvailableQty),
              }]
            : [],
        });
        onClose();
      } catch (err: any) {
        setErrorMsg(err.message || 'Failed to update batch details.');
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Edit Batch: ${batch.runNumber || batch.batchNumber}`}
      subtitle={`Product: ${batch.productName} • Modify dates, status, or packing size (SKU) distribution`}
      maxWidth="2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        {errorMsg && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2 text-red-700 font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Product and Batch Info Banner */}
        <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-xl flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-[10px] text-blue-700 uppercase font-extrabold tracking-wider block">
              Associated Product
            </span>
            <span className="font-bold text-slate-900 text-sm">{batch.productName}</span>
            {isMultiBatchRun && (
              <span className="ml-2 px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-200 text-[10px] font-bold">
                Multi-SKU Batch Distribution
              </span>
            )}
          </div>
          <div className="text-right">
            <span className="text-[10px] text-slate-500 uppercase font-bold block">
              Product Shelf Life
            </span>
            <span className="text-xs font-bold text-blue-800 bg-white px-2 py-0.5 rounded border border-blue-200 inline-block font-mono-numbers">
              {productShelfLife} Days
            </span>
          </div>
        </div>

        {/* Batch Number, Status & Total Production */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Batch Code <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              disabled={isMultiBatchRun}
              value={batchNumber}
              onChange={e => setBatchNumber(e.target.value.toUpperCase())}
              placeholder="e.g. DE062026"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold font-mono text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none disabled:opacity-70"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Total Production ({totalProductionUnit})
            </label>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={0}
                step="any"
                value={totalProductionQty || ''}
                onChange={e => setTotalProductionQty(parseFloat(e.target.value) || 0)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold font-mono-numbers text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
              />
              <select
                value={totalProductionUnit}
                onChange={e => setTotalProductionUnit(e.target.value as 'KG' | 'Litres')}
                className="px-2 py-2 bg-slate-100 border border-slate-200 rounded-lg text-xs font-bold text-slate-800"
              >
                <option value="KG">KG</option>
                <option value="Litres">Litres</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Batch Lifecycle Status <span className="text-red-500">*</span>
            </label>
            <select
              value={status}
              onChange={e => setStatus(e.target.value as BatchStatus)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
            >
              <option value="active">Active (Fresh / In Stock)</option>
              <option value="near_expiry">Near Expiry (Urgent Dispatch)</option>
              <option value="expired">Expired (Locked from Dispatch)</option>
              <option value="exhausted">Exhausted (Zero Stock)</option>
            </select>
          </div>
        </div>

        {/* Production & Expiry Dates */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Production Date <span className="text-red-500">*</span>
            </label>
            <input
              type="date"
              required
              value={productionDate}
              onChange={e => setProductionDate(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none font-mono-numbers"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block font-bold text-slate-700">
                Expiry Date <span className="text-red-500">*</span>
              </label>
              <button
                type="button"
                onClick={handleRecalculateExpiry}
                className="text-[10px] text-blue-600 hover:text-blue-800 font-semibold flex items-center gap-0.5"
                title={`Reset expiry to production date + ${productShelfLife} days`}
              >
                <RotateCcw className="w-2.5 h-2.5" />
                <span>Standard ({productShelfLife}d)</span>
              </button>
            </div>
            <input
              type="date"
              required
              value={expiryDate}
              onChange={e => setExpiryDate(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none font-mono-numbers"
            />
          </div>
        </div>

        {/* Packing Size (SKU) Distribution Editor */}
        {skuRows.length > 0 ? (
          <div className="p-3.5 bg-blue-50/40 border border-blue-200 rounded-2xl space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Package className="w-4 h-4 text-blue-700" />
                <span className="font-bold text-slate-900">Packing Size Distribution (SKUs)</span>
              </div>
              <div className="flex items-center gap-2 text-[11px] font-mono-numbers">
                <span className="px-2 py-0.5 rounded-full bg-white border border-blue-200 font-bold text-blue-900">
                  Packed: {packedSummary.totalWeight} {totalProductionUnit} ({packedSummary.totalProducedPacks} packs)
                </span>
                {totalProductionQty > 0 && (
                  packedSummary.remaining === 0 ? (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold">
                      ✓ Exact Match
                    </span>
                  ) : packedSummary.remaining < 0 ? (
                    <button
                      type="button"
                      onClick={() => setTotalProductionQty(packedSummary.totalWeight)}
                      className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 border border-red-200 font-bold hover:bg-red-200"
                    >
                      Exceeds by {Math.abs(packedSummary.remaining)} {totalProductionUnit} (Click to set Total)
                    </button>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 font-bold">
                      Remaining: {packedSummary.remaining} {totalProductionUnit}
                    </span>
                  )
                )}
              </div>
            </div>

            <div className="bg-white border border-blue-100 rounded-xl divide-y divide-slate-100 overflow-hidden">
              <div className="grid grid-cols-12 gap-2 px-3 py-2 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <div className="col-span-4">Packing Size (SKU)</div>
                <div className="col-span-3 text-center">Produced Packs</div>
                <div className="col-span-3 text-center">Available Stock</div>
                <div className="col-span-2 text-right">Weight</div>
              </div>

              {skuRows.map(row => {
                const rowWeight = Number((row.producedQty * row.unitWeight).toFixed(3));
                const isActive = row.producedQty > 0 || Boolean(row.batchId);

                return (
                  <div
                    key={row.skuId}
                    className={`grid grid-cols-12 gap-2 px-3 py-2 items-center ${
                      isActive ? 'bg-blue-50/30' : 'hover:bg-slate-50/50'
                    }`}
                  >
                    <div className="col-span-4">
                      <div className="font-bold text-slate-900">{row.label}</div>
                      <div className="text-[10px] text-slate-400 font-mono">
                        {row.batchNumber ? `#${row.batchNumber}` : 'New SKU in batch'}
                      </div>
                    </div>

                    <div className="col-span-3 flex justify-center">
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={row.producedQty || ''}
                        placeholder="0"
                        onChange={e => handleSkuFieldChange(row.skuId, 'producedQty', parseFloat(e.target.value) || 0)}
                        className="w-20 px-2 py-1 text-center bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono-numbers font-bold text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
                      />
                    </div>

                    <div className="col-span-3 flex justify-center">
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={row.availableQty || ''}
                        placeholder="0"
                        onChange={e => handleSkuFieldChange(row.skuId, 'availableQty', parseFloat(e.target.value) || 0)}
                        className="w-20 px-2 py-1 text-center bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono-numbers font-bold text-slate-900 focus:bg-white focus:border-blue-500 focus:outline-none"
                      />
                    </div>

                    <div className="col-span-2 text-right font-mono-numbers text-xs font-bold text-blue-700">
                      {rowWeight} {totalProductionUnit}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Total Produced Quantity <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                min="0"
                required
                value={fallbackProducedQty}
                onChange={e => setFallbackProducedQty(parseFloat(e.target.value) || 0)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none font-mono-numbers"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Available Cold Storage Stock <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                min="0"
                required
                value={fallbackAvailableQty}
                onChange={e => setFallbackAvailableQty(parseFloat(e.target.value) || 0)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none font-mono-numbers"
              />
            </div>
          </div>
        )}

        {/* Notes / QC Remarks */}
        <div>
          <label className="block font-bold text-slate-700 mb-1">
            Batch Notes & Quality Control Remarks
          </label>
          <textarea
            rows={2}
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="e.g. Silo 2 cooling verified, fat 4.5% SNF 8.8%, packaging sealed properly..."
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none resize-none"
          />
        </div>

        {/* Action Buttons */}
        <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            isLoading={isSubmitting}
            icon={<CheckCircle2 className="w-4 h-4" />}
          >
            Save Batch Changes
          </Button>
        </div>
      </form>
    </Modal>
  );
};
