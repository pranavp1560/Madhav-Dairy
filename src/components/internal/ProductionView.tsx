import React, { useState } from 'react';
import { useDairy } from '../../context/DairyContext';
import { StatusBadge } from '../ui/StatusBadge';
import { Button } from '../ui/Button';
import { Modal } from '../common/Modal';
import { Batch } from '../../types/dairy';
import { EditBatchModal } from './EditBatchModal';
import {
  Factory,
  Plus,
  Search,
  Filter,
  Layers,
  Calendar,
  Eye,
  CheckCircle2,
  Clock,
  Edit2,
  Trash2,
  AlertCircle
} from 'lucide-react';

interface ProductionViewProps {
  onOpenCreateBatch: () => void;
  onSelectBatch: (id: string) => void;
}

export const ProductionView: React.FC<ProductionViewProps> = ({
  onOpenCreateBatch,
  onSelectBatch,
}) => {
  const { batches, products, deleteProductionBatch, hasPermission } = useDairy();

  const canEditBatch = hasPermission('batches', 'edit');
  const canDeleteBatch = hasPermission('batches', 'delete');

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProduct, setSelectedProduct] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState('all');
  const [editingBatch, setEditingBatch] = useState<Batch | null>(null);
  const [batchToDelete, setBatchToDelete] = useState<Batch | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleConfirmDeleteBatch = async () => {
    if (!batchToDelete) return;
    setIsDeleting(true);
    try {
      await deleteProductionBatch(batchToDelete.id);
      setBatchToDelete(null);
    } catch {
      // toast handled in context
    } finally {
      setIsDeleting(false);
    }
  };

  const filteredBatches = batches.filter(b => {
    const matchesSearch =
      b.batchNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
      b.productName.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesProduct = selectedProduct === 'all' || b.productId === selectedProduct;
    const matchesStatus = selectedStatus === 'all' || b.status === selectedStatus;
    return matchesSearch && matchesProduct && matchesStatus;
  });

  const totalUnitsProduced = batches.reduce((acc, b) => acc + b.producedQty, 0);
  const totalAvailableStock = batches.reduce((acc, b) => acc + b.availableQty, 0);

  return (
    <div className="space-y-4">
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
        <div>
          <h2 className="text-base font-bold text-slate-900">Dairy Production & Batches</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Every production run creates an immutable batch code linking lot, packaging, and shelf expiry
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          icon={<Plus className="w-4 h-4" />}
          onClick={onOpenCreateBatch}
        >
          + Log Production Run
        </Button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
          <span className="text-[11px] font-medium text-slate-500 block">Total Active Batches</span>
          <p className="text-xl font-bold text-slate-900 font-mono-numbers mt-1">{batches.length}</p>
          <span className="text-[10px] text-blue-600 font-medium">Traceable lifecycle</span>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
          <span className="text-[11px] font-medium text-slate-500 block">Total Units Manufactured</span>
          <p className="text-xl font-bold text-slate-900 font-mono-numbers mt-1">
            {totalUnitsProduced.toLocaleString()}
          </p>
          <span className="text-[10px] text-blue-600 font-medium">Recorded in production log</span>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
          <span className="text-[11px] font-medium text-slate-500 block">Current Cold Room Stock</span>
          <p className="text-xl font-bold text-slate-900 font-mono-numbers mt-1">
            {totalAvailableStock.toLocaleString()}
          </p>
          <span className="text-[10px] text-blue-600 font-medium">Available for retailer dispatch</span>
        </div>
      </div>

      {/* Search and Filters */}
      <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-sm flex flex-col md:flex-row gap-3 items-center justify-between">
        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search by Batch code or Product name..."
            className="w-full text-xs pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 focus:bg-white transition-colors"
          />
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto">
          <select
            value={selectedProduct}
            onChange={e => setSelectedProduct(e.target.value)}
            className="text-xs bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800 focus:outline-none focus:border-blue-600 cursor-pointer"
          >
            <option value="all">All Products</option>
            {products.map(p => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>

          <select
            value={selectedStatus}
            onChange={e => setSelectedStatus(e.target.value)}
            className="text-xs bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800 focus:outline-none focus:border-blue-600 cursor-pointer"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="near_expiry">Near Expiry</option>
            <option value="expired">Expired</option>
          </select>
        </div>
      </div>

      {/* Production List Table (Section 11) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[750px]">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px] tracking-wider font-semibold">
              <tr>
                <th className="py-3 px-4">Batch Number</th>
                <th className="py-3 px-3">Product Name</th>
                <th className="py-3 px-3">Production Date</th>
                <th className="py-3 px-3">Expiry Date</th>
                <th className="py-3 px-3 text-right">Produced</th>
                <th className="py-3 px-3 text-right">Available</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-800">
              {filteredBatches.map(b => (
                <tr key={b.id} className="hover:bg-blue-50/30 transition-colors">
                  <td className="py-3 px-4">
                    <span className="font-mono-numbers font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                      {b.batchNumber}
                    </span>
                    {b.runNumber && b.runNumber !== b.batchNumber && (
                      <span className="block text-[10px] text-slate-400 font-mono mt-0.5">
                        Batch Run: {b.runNumber}
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-3 font-semibold text-slate-900">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span>{b.productName}</span>
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                        {b.variantName || b.unit}
                      </span>
                    </div>
                  </td>
                  <td className="py-3 px-3 font-mono-numbers text-slate-600">{b.productionDate}</td>
                  <td className="py-3 px-3 font-mono-numbers text-slate-600">{b.expiryDate}</td>
                  <td className="py-3 px-3 text-right font-mono-numbers font-medium text-slate-700">
                    {b.producedQty.toLocaleString()} <span className="text-[10px] text-slate-400">{b.unit}</span>
                  </td>
                  <td className="py-3 px-3 text-right font-mono-numbers font-bold text-slate-900">
                    {b.availableQty.toLocaleString()} <span className="text-[10px] text-slate-400">{b.unit}</span>
                  </td>
                  <td className="py-3 px-3">
                    <StatusBadge status={b.status} size="sm" />
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      {canEditBatch && (
                        <button
                          onClick={() => setEditingBatch(b)}
                          className="px-2.5 py-1 rounded bg-slate-100 hover:bg-amber-50 hover:text-amber-700 text-slate-700 font-medium text-xs transition-colors inline-flex items-center gap-1"
                          title="Edit Batch Details"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                      )}
                      <button
                        onClick={() => onSelectBatch(b.id)}
                        className="px-2.5 py-1 rounded bg-slate-100 hover:bg-blue-50 hover:text-blue-600 text-slate-700 font-medium text-xs transition-colors inline-flex items-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Trace</span>
                      </button>
                      {canDeleteBatch && (
                        <button
                          onClick={() => setBatchToDelete(b)}
                          className="p-1.5 rounded bg-slate-100 hover:bg-red-50 hover:text-red-600 text-slate-600 transition-colors"
                          title="Delete Batch (RBAC Managed)"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <EditBatchModal
        isOpen={Boolean(editingBatch)}
        onClose={() => setEditingBatch(null)}
        batch={editingBatch}
      />

      {batchToDelete && (
        <Modal
          isOpen={Boolean(batchToDelete)}
          onClose={() => !isDeleting && setBatchToDelete(null)}
          title="Delete Production Batch"
          subtitle={`Are you sure you want to permanently delete Batch #${batchToDelete.batchNumber}?`}
          maxWidth="md"
        >
          <div className="space-y-4 text-xs">
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2.5 text-red-900">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-xs text-red-800">Permanent Batch Removal</p>
                <p className="text-[11px] text-red-700 mt-0.5">
                  This will remove Batch #{batchToDelete.batchNumber} ({batchToDelete.productName}) along with its batch stock and inventory transaction records. Batches linked to existing invoices cannot be deleted.
                </p>
              </div>
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">Batch Number:</span>
                <span className="font-bold font-mono text-slate-900">{batchToDelete.batchNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Product / Pack:</span>
                <span className="font-semibold text-slate-800">{batchToDelete.productName} ({batchToDelete.variantName || batchToDelete.unit})</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Produced / Available:</span>
                <span className="font-bold font-mono text-slate-900">{batchToDelete.producedQty} / {batchToDelete.availableQty} {batchToDelete.unit}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Expiry Date:</span>
                <span className="font-mono text-slate-700">{batchToDelete.expiryDate}</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setBatchToDelete(null)}
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDeleteBatch}
                className="px-3.5 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-bold transition-colors disabled:opacity-50 flex items-center gap-1.5"
              >
                {isDeleting ? (
                  <span>Deleting...</span>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Confirm Delete Batch</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
