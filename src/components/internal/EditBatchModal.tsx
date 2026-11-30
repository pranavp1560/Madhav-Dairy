import React, { useState, useEffect } from 'react';
import { useDairy } from '../../context/DairyContext';
import { Modal } from '../common/Modal';
import { Batch, BatchStatus } from '../../types/dairy';
import { Button } from '../ui/Button';
import { addShelfLifeDays } from '../../utils/dateUtils';
import {
  Layers,
  Calendar,
  AlertTriangle,
  Package,
  RotateCcw,
  CheckCircle2,
  FileText,
  Activity
} from 'lucide-react';

interface EditBatchModalProps {
  isOpen: boolean;
  onClose: () => void;
  batch: Batch | null;
}

export const EditBatchModal: React.FC<EditBatchModalProps> = ({
  isOpen,
  onClose,
  batch,
}) => {
  const { products, updateProductionBatch } = useDairy();

  const [batchNumber, setBatchNumber] = useState('');
  const [productionDate, setProductionDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [producedQty, setProducedQty] = useState<number>(0);
  const [availableQty, setAvailableQty] = useState<number>(0);
  const [status, setStatus] = useState<BatchStatus>('active');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const matchedProduct = products.find(p => p.id === batch?.productId || p.name === batch?.productName);
  const productShelfLife = matchedProduct?.shelfLifeDays || 7;

  useEffect(() => {
    if (batch && isOpen) {
      setBatchNumber(batch.batchNumber);
      setProductionDate(batch.productionDate || '');
      setExpiryDate(batch.expiryDate || '');
      setProducedQty(batch.producedQty || 0);
      setAvailableQty(batch.availableQty || 0);
      setStatus(batch.status || 'active');
      setNotes(batch.notes || '');
      setErrorMsg(null);
    }
  }, [batch, isOpen]);

  if (!batch) return null;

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

    if (!productionDate) {
      setErrorMsg('Production date is required.');
      return;
    }

    if (!expiryDate) {
      setErrorMsg('Expiry date is required.');
      return;
    }

    if (expiryDate < productionDate) {
      setErrorMsg('Expiry date cannot precede the production date.');
      return;
    }

    if (producedQty < 0) {
      setErrorMsg('Produced quantity cannot be negative.');
      return;
    }

    if (availableQty < 0) {
      setErrorMsg('Available stock cannot be negative.');
      return;
    }

    if (availableQty > producedQty) {
      setErrorMsg(`Available stock (${availableQty}) cannot exceed total produced quantity (${producedQty}).`);
      return;
    }

    setIsSubmitting(true);
    try {
      await updateProductionBatch(batch.id, {
        batchNumber: batchNumber.trim().toUpperCase(),
        productionDate,
        expiryDate,
        producedQty: Number(producedQty),
        availableQty: Number(availableQty),
        status,
        notes: notes.trim() || undefined,
      });
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to update batch details.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Edit Batch: ${batch.batchNumber}`}
      subtitle={`Product: ${batch.productName} • Packaging: ${batch.unit}`}
      maxWidth="xl"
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
            <span className="text-[11px] text-slate-500 block">Unit: {batch.unit}</span>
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

        {/* Batch Number & Status */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Batch Code / Number <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              value={batchNumber}
              onChange={e => setBatchNumber(e.target.value.toUpperCase())}
              placeholder="e.g. JA302026, MH152026"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold font-mono text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
            />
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

        {/* Quantities */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Total Produced Quantity <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <input
                type="number"
                min="0"
                required
                value={producedQty}
                onChange={e => setProducedQty(parseFloat(e.target.value) || 0)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none font-mono-numbers"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-slate-400 font-medium">
                {batch.unit}
              </span>
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Available Cold Storage Stock <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <input
                type="number"
                min="0"
                required
                value={availableQty}
                onChange={e => setAvailableQty(parseFloat(e.target.value) || 0)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none font-mono-numbers"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-slate-400 font-medium">
                {batch.unit}
              </span>
            </div>
            <span className="text-[10px] text-slate-500 mt-0.5 block">
              Adjustable for stock inventory audits or physical reconciliation
            </span>
          </div>
        </div>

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
