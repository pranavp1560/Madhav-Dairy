import React, { useState, useEffect } from 'react';
import { useDairy } from '../../context/DairyContext';
import { Modal } from '../common/Modal';
import { Retailer } from '../../types/dairy';
import { Check, Edit2, UserPlus } from 'lucide-react';

interface AddCustomerModalProps {
  isOpen: boolean;
  onClose: () => void;
  customerToEdit?: Retailer | null;
}

export const AddCustomerModal: React.FC<AddCustomerModalProps> = ({ isOpen, onClose, customerToEdit }) => {
  const { registerRetailer, updateCustomer, salesChannels } = useDairy();

  const isEditMode = Boolean(customerToEdit);

  const [businessName, setBusinessName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [area, setArea] = useState('');
  const [gstin, setGstin] = useState('');
  const [creditLimit, setCreditLimit] = useState(50000);
  const [salesChannelId, setSalesChannelId] = useState('');
  const [status, setStatus] = useState<'active' | 'inactive'>('active');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Sync form fields when modal opens in Add or Edit mode
  useEffect(() => {
    if (!isOpen) return;

    if (customerToEdit) {
      setBusinessName(customerToEdit.businessName || '');
      setOwnerName(customerToEdit.ownerName || '');
      setMobile(customerToEdit.mobile || '');
      setEmail(customerToEdit.email || '');
      setAddress(customerToEdit.address || '');
      setArea(customerToEdit.area || '');
      setGstin(customerToEdit.gstin || '');
      setCreditLimit(customerToEdit.creditLimit ?? 50000);
      setStatus(customerToEdit.status || 'active');
      const fallbackCh = salesChannels.find(c => c.code === 'WHOLESALE') || salesChannels[0];
      setSalesChannelId(customerToEdit.salesChannelId || fallbackCh?.id || '');
    } else {
      setBusinessName('');
      setOwnerName('');
      setMobile('');
      setEmail('');
      setAddress('');
      setArea('');
      setGstin('');
      setCreditLimit(50000);
      setStatus('active');
      const defaultCh = salesChannels.find(c => c.code === 'WHOLESALE') || salesChannels[0];
      setSalesChannelId(defaultCh?.id || '');
    }
  }, [isOpen, customerToEdit, salesChannels]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessName.trim() || !ownerName.trim() || !mobile.trim()) return;

    setIsSubmitting(true);
    try {
      if (customerToEdit) {
        await updateCustomer(customerToEdit.id, {
          businessName: businessName.trim(),
          ownerName: ownerName.trim(),
          mobile: mobile.trim(),
          email: email.trim() || undefined,
          address: address.trim() || 'Address not specified',
          area: area.trim() || undefined,
          gstin: gstin.trim() ? gstin.trim().toUpperCase() : undefined,
          creditLimit,
          salesChannelId: salesChannelId || undefined,
          status,
        });
      } else {
        await registerRetailer({
          businessName: businessName.trim(),
          ownerName: ownerName.trim(),
          mobile: mobile.trim(),
          email: email.trim() || undefined,
          address: address.trim() || 'Address not specified',
          area: area.trim() || undefined,
          gstin: gstin.trim() ? gstin.trim().toUpperCase() : undefined,
          creditLimit,
          salesChannelId: salesChannelId || undefined,
        });
      }

      onClose();
    } catch (err) {
      console.error(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEditMode ? `Edit Customer: ${customerToEdit?.businessName}` : 'Add New Retailer / Customer'}
      subtitle={isEditMode ? 'Update retail store profile, channel tier, credit limit, and contact details' : 'Register a new retail store, dairy distributor or institutional buyer'}
      maxWidth="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        <div>
          <label className="block font-bold text-slate-700 mb-1">
            Business / Store Name <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            required
            value={businessName}
            onChange={e => setBusinessName(e.target.value)}
            placeholder="e.g. Mahalakshmi Dairy & Sweets"
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Proprietor / Owner Name <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              value={ownerName}
              onChange={e => setOwnerName(e.target.value)}
              placeholder="e.g. Ramesh Kadam"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Mobile Contact Number <span className="text-red-500">*</span>
            </label>
            <input
              type="tel"
              required
              value={mobile}
              onChange={e => setMobile(e.target.value)}
              placeholder="e.g. 9822012345"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono-numbers text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Email Address <span className="text-slate-400 font-normal">(Optional, for portal access)</span>
            </label>
            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="e.g. store@example.com"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Route / Area
            </label>
            <input
              type="text"
              value={area}
              onChange={e => setArea(e.target.value)}
              placeholder="e.g. Satara City Center"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              GSTIN Number <span className="text-slate-400 font-normal">(Optional, 15 chars)</span>
            </label>
            <input
              type="text"
              maxLength={15}
              value={gstin}
              onChange={e => setGstin(e.target.value.toUpperCase())}
              placeholder="e.g. 27AAAAA0000A1Z5"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-medium text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Credit Limit (₹)
            </label>
            <input
              type="number"
              min="0"
              step="5000"
              value={creditLimit}
              onChange={e => setCreditLimit(parseInt(e.target.value) || 0)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono-numbers text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>

        <div className={`grid grid-cols-1 ${isEditMode ? 'sm:grid-cols-2' : ''} gap-3`}>
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Sales Channel / Pricing Tier <span className="text-red-500">*</span>
            </label>
            <select
              value={salesChannelId}
              onChange={e => setSalesChannelId(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
            >
              {salesChannels.filter(c => c.isActive).map(ch => (
                <option key={ch.id} value={ch.id}>
                  {ch.name} ({ch.code})
                </option>
              ))}
            </select>
            <span className="text-[10px] text-slate-500 mt-0.5 block">
              Determines automated pricing rules applied when this customer places orders.
            </span>
          </div>

          {isEditMode && (
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Account Status
              </label>
              <select
                value={status}
                onChange={e => setStatus(e.target.value as 'active' | 'inactive')}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          )}
        </div>

        <div>
          <label className="block font-bold text-slate-700 mb-1">
            Shop Address
          </label>
          <textarea
            rows={2}
            value={address}
            onChange={e => setAddress(e.target.value)}
            placeholder="e.g. Shop No. 12, Market Yard Main Road, Satara - 415002"
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
          />
        </div>

        <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 bg-slate-100 rounded-xl"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting || !businessName.trim() || !mobile.trim()}
            className="px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 active:bg-blue-800 disabled:opacity-50 rounded-xl shadow-xs flex items-center gap-1.5"
          >
            {isEditMode ? <Edit2 className="w-3.5 h-3.5" /> : <Check className="w-4 h-4" />}
            <span>
              {isSubmitting
                ? (isEditMode ? 'Saving Changes...' : 'Registering...')
                : (isEditMode ? 'Save Customer Changes' : 'Register Retailer')}
            </span>
          </button>
        </div>
      </form>
    </Modal>
  );
};
