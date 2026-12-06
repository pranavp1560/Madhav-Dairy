import React, { useState, useEffect, useMemo } from 'react';
import { useDairy } from '../../context/DairyContext';
import { Modal } from '../common/Modal';
import { Invoice } from '../../types/dairy';
import { Button } from '../ui/Button';
import { AlertTriangle, CheckCircle2, FileText, Trash2, Plus } from 'lucide-react';

interface EditInvoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoice: Invoice | null;
}

interface EditableInvoiceRow {
  id?: string;
  skuId?: string;
  batchId?: string;
  productId: string;
  productName: string;
  batchNumber: string;
  unit: string;
  quantity: number;
  rate: number;
  taxPercent: number;
  discount: number;
}

export const EditInvoiceModal: React.FC<EditInvoiceModalProps> = ({
  isOpen,
  onClose,
  invoice,
}) => {
  const { products, updateInvoice } = useDairy();

  const [invoiceDate, setInvoiceDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<EditableInvoiceRow[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (invoice && isOpen) {
      setInvoiceDate(invoice.date || new Date().toISOString().split('T')[0]);
      setDueDate(invoice.dueDate || invoice.date || new Date().toISOString().split('T')[0]);
      setNotes(invoice.notes || '');
      setRows(
        (invoice.items || []).map(it => ({
          id: it.id,
          skuId: it.skuId,
          batchId: it.batchId,
          productId: it.productId,
          productName: it.productName,
          batchNumber: it.batchNumber,
          unit: it.unit,
          quantity: Number(it.quantity),
          rate: Number(it.rate),
          taxPercent: Number(it.taxPercent || 0),
          discount: Number(it.discount || 0),
        }))
      );
      setErrorMsg(null);
    }
  }, [invoice, isOpen]);

  const totals = useMemo(() => {
    let subtotal = 0;
    let discountAmount = 0;
    let taxAmount = 0;

    rows.forEach(r => {
      const lineSub = (Number(r.quantity) || 0) * (Number(r.rate) || 0);
      const disc = Number(r.discount) || 0;
      const taxable = Math.max(0, lineSub - disc);
      const tax = taxable * ((Number(r.taxPercent) || 0) / 100);
      subtotal += lineSub;
      discountAmount += disc;
      taxAmount += tax;
    });

    subtotal = Number(subtotal.toFixed(2));
    discountAmount = Number(discountAmount.toFixed(2));
    taxAmount = Number(taxAmount.toFixed(2));
    const grandTotal = Number(Math.max(0, subtotal - discountAmount + taxAmount).toFixed(2));
    const paid = invoice?.paidAmount || 0;
    const balance = Number(Math.max(0, grandTotal - paid).toFixed(2));

    return { subtotal, discountAmount, taxAmount, grandTotal, paid, balance };
  }, [rows, invoice]);

  if (!invoice) return null;

  const handleRowChange = (idx: number, field: keyof EditableInvoiceRow, value: number) => {
    setRows(prev =>
      prev.map((row, i) => (i === idx ? { ...row, [field]: Math.max(0, value) } : row))
    );
  };

  const handleAddRow = () => {
    const firstProd = products[0];
    if (!firstProd) return;
    const firstSku = firstProd.skus?.[0];
    setRows(prev => [
      ...prev,
      {
        skuId: firstSku?.id,
        productId: firstProd.id,
        productName: firstProd.name,
        batchNumber: 'BATCH-STD',
        unit: firstSku?.variantName || firstSku?.packSize || firstProd.unit || 'pack',
        quantity: 1,
        rate: firstSku?.sellingPrice || firstProd.defaultPrice || 0,
        taxPercent: 0,
        discount: 0,
      },
    ]);
  };

  const handleSelectProductSku = (idx: number, compound: string) => {
    const [prodId, skuId] = compound.split('::');
    const prod = products.find(p => p.id === prodId);
    if (!prod) return;
    const sku = prod.skus?.find(s => s.id === skuId);
    setRows(prev =>
      prev.map((row, i) =>
        i === idx
          ? {
              ...row,
              id: undefined,
              productId: prod.id,
              skuId: sku?.id,
              productName: prod.name,
              unit: sku?.variantName || sku?.packSize || prod.unit || 'pack',
              rate: sku?.sellingPrice || prod.defaultPrice || row.rate,
            }
          : row
      )
    );
  };

  const handleRemoveRow = (idx: number) => {
    if (rows.length <= 1) return;
    setRows(prev => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!invoiceDate || !dueDate) {
      setErrorMsg('Invoice date and due date are required.');
      return;
    }
    if (dueDate < invoiceDate) {
      setErrorMsg('Due date cannot precede invoice date.');
      return;
    }
    if (rows.length === 0) {
      setErrorMsg('Invoice must contain at least one item.');
      return;
    }
    for (const r of rows) {
      if (r.quantity <= 0) {
        setErrorMsg(`Quantity for "${r.productName}" must be greater than zero.`);
        return;
      }
      if (r.rate < 0) {
        setErrorMsg(`Rate for "${r.productName}" cannot be negative.`);
        return;
      }
    }

    setIsSubmitting(true);
    try {
      await updateInvoice(invoice.id, {
        date: invoiceDate,
        dueDate,
        notes: notes.trim() || undefined,
        items: rows.map(r => ({
          id: r.id,
          skuId: r.skuId,
          productId: r.productId,
          batchId: r.batchId,
          quantity: Number(r.quantity),
          rate: Number(r.rate),
          taxPercent: Number(r.taxPercent || 0),
          discount: Number(r.discount || 0),
        })),
      });
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to update invoice.');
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
      title={`Edit Invoice: ${invoice.invoiceNumber}`}
      subtitle={`Customer: ${invoice.retailerName} • Updates invoice totals and synchronizes customer ledger`}
      maxWidth="3xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        {errorMsg && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2 text-rose-700 font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Dates & Notes */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Invoice Date <span className="text-red-500">*</span>
            </label>
            <input
              type="date"
              required
              value={invoiceDate}
              onChange={e => setInvoiceDate(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono-numbers font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Due Date <span className="text-red-500">*</span>
            </label>
            <input
              type="date"
              required
              value={dueDate}
              onChange={e => setDueDate(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono-numbers font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Notes / Remarks</label>
            <input
              type="text"
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Optional invoice notes..."
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>

        {/* Line Items Table */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-slate-800 uppercase text-[11px] tracking-wider flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-blue-600" />
              <span>Invoice Line Items</span>
            </h4>
            {products.length > 0 && (
              <button
                type="button"
                onClick={handleAddRow}
                className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-bold text-[11px] inline-flex items-center gap-1"
              >
                <Plus className="w-3 h-3" />
                <span>Add Item</span>
              </button>
            )}
          </div>

          <div className="border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[660px]">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[10px] uppercase font-bold">
                <tr>
                  <th className="py-2.5 px-3">Product & Pack</th>
                  <th className="py-2.5 px-2 text-center w-20">Qty</th>
                  <th className="py-2.5 px-2 text-center w-24">Rate (₹)</th>
                  <th className="py-2.5 px-2 text-center w-20">Disc (₹)</th>
                  <th className="py-2.5 px-2 text-center w-20">Tax (%)</th>
                  <th className="py-2.5 px-3 text-right w-28">Line Total</th>
                  <th className="py-2.5 px-2 text-center w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row, idx) => {
                  const lineSub = (Number(row.quantity) || 0) * (Number(row.rate) || 0);
                  const taxable = Math.max(0, lineSub - (Number(row.discount) || 0));
                  const lineTotal = taxable + taxable * ((Number(row.taxPercent) || 0) / 100);

                  return (
                    <tr key={idx} className="hover:bg-slate-50/50">
                      <td className="py-2 px-3">
                        {row.id ? (
                          <div>
                            <span className="font-bold text-slate-900 block">{row.productName}</span>
                            <span className="text-[10px] text-slate-500">
                              {row.unit} &bull; Batch: {row.batchNumber}
                            </span>
                          </div>
                        ) : (
                          <select
                            value={`${row.productId}::${row.skuId || ''}`}
                            onChange={e => handleSelectProductSku(idx, e.target.value)}
                            className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-900"
                          >
                            {products.map(p =>
                              p.skus && p.skus.length > 0 ? (
                                p.skus.map(s => (
                                  <option key={s.id} value={`${p.id}::${s.id}`}>
                                    {p.name} — {s.variantName || s.packSize}
                                  </option>
                                ))
                              ) : (
                                <option key={p.id} value={`${p.id}::`}>
                                  {p.name}
                                </option>
                              )
                            )}
                          </select>
                        )}
                      </td>

                      <td className="py-2 px-2">
                        <input
                          type="number"
                          min="0.01"
                          step="any"
                          value={row.quantity}
                          onChange={e => handleRowChange(idx, 'quantity', parseFloat(e.target.value) || 0)}
                          className="w-full px-2 py-1.5 text-center bg-white border border-slate-300 rounded-lg font-mono-numbers font-bold text-slate-900"
                        />
                      </td>

                      <td className="py-2 px-2">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={row.rate}
                          onChange={e => handleRowChange(idx, 'rate', parseFloat(e.target.value) || 0)}
                          className="w-full px-2 py-1.5 text-center bg-white border border-slate-300 rounded-lg font-mono-numbers font-bold text-slate-900"
                        />
                      </td>

                      <td className="py-2 px-2">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={row.discount}
                          onChange={e => handleRowChange(idx, 'discount', parseFloat(e.target.value) || 0)}
                          className="w-full px-2 py-1.5 text-center bg-white border border-slate-300 rounded-lg font-mono-numbers text-slate-800"
                        />
                      </td>

                      <td className="py-2 px-2">
                        <input
                          type="number"
                          min="0"
                          step="0.1"
                          value={row.taxPercent}
                          onChange={e => handleRowChange(idx, 'taxPercent', parseFloat(e.target.value) || 0)}
                          className="w-full px-2 py-1.5 text-center bg-white border border-slate-300 rounded-lg font-mono-numbers text-slate-800"
                        />
                      </td>

                      <td className="py-2 px-3 text-right font-mono-numbers font-bold text-slate-900">
                        ₹{lineTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>

                      <td className="py-2 px-2 text-center">
                        <button
                          type="button"
                          disabled={rows.length <= 1}
                          onClick={() => handleRemoveRow(idx)}
                          className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-20"
                          title="Remove item"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Totals Summary */}
        <div className="p-3.5 bg-blue-50/60 border border-blue-200 rounded-xl grid grid-cols-2 sm:grid-cols-5 gap-3 font-mono-numbers text-center">
          <div>
            <span className="text-[10px] text-slate-500 uppercase font-bold block">Subtotal</span>
            <span className="font-bold text-slate-900">₹{totals.subtotal.toLocaleString('en-IN')}</span>
          </div>
          <div>
            <span className="text-[10px] text-slate-500 uppercase font-bold block">Discount</span>
            <span className="font-bold text-slate-700">₹{totals.discountAmount.toLocaleString('en-IN')}</span>
          </div>
          <div>
            <span className="text-[10px] text-slate-500 uppercase font-bold block">Tax</span>
            <span className="font-bold text-slate-700">₹{totals.taxAmount.toLocaleString('en-IN')}</span>
          </div>
          <div>
            <span className="text-[10px] text-blue-700 uppercase font-bold block">New Total</span>
            <span className="font-black text-blue-900 text-sm">₹{totals.grandTotal.toLocaleString('en-IN')}</span>
          </div>
          <div>
            <span className="text-[10px] text-rose-600 uppercase font-bold block">Updated Balance</span>
            <span className="font-black text-rose-700 text-sm">₹{totals.balance.toLocaleString('en-IN')}</span>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={isSubmitting}
            onClick={onClose}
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
            Save Invoice Changes
          </Button>
        </div>
      </form>
    </Modal>
  );
};
