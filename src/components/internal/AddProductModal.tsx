import React, { useState, useEffect } from 'react';
import { useDairy } from '../../context/DairyContext';
import { Modal } from '../common/Modal';
import { SalesChannel } from '../../types/dairy';
import {
  Plus,
  Check,
  Package,
  AlertTriangle,
  Layers,
  Trash2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

interface AddProductModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ChannelPriceInput {
  channelId: string;
  channelName: string;
  channelCode: string;
  standardPrice: number;
  minimumPrice: number;
}

interface SkuDraft {
  localId: string;
  packSize: string;
  skuCode: string;
  isSkuCodeCustom: boolean;
  unit: string;
  mrp: number;
  sellingPrice: number;
  channelPrices: ChannelPriceInput[];
  hasCustomChannelPrices: boolean;
  showPricing: boolean;
}

const PACK_PRESETS: { label: string; packSize: string; unit: string }[] = [
  { label: '250 GM', packSize: '250 GM', unit: 'pouch' },
  { label: '500 GM', packSize: '500 GM', unit: 'pouch' },
  { label: '1 KG', packSize: '1 KG', unit: 'pouch' },
  { label: '5 KG', packSize: '5 KG', unit: 'tub' },
  { label: '10 KG', packSize: '10 KG', unit: 'tub' },
  { label: '500 ML', packSize: '500 ml', unit: 'bottle' },
  { label: '1 Ltr', packSize: '1 Litre', unit: 'bottle' },
];

function buildSkuCode(productName: string, packSize: string, index: number): string {
  const prefix =
    productName
      .replace(/[^A-Za-z0-9]/g, '')
      .slice(0, 4)
      .toUpperCase() || 'SKU';
  const suffix =
    packSize
      .replace(/[^A-Za-z0-9]/g, '')
      .toUpperCase()
      .slice(0, 8) || `V${index + 1}`;
  return `${prefix}-${suffix}`;
}

function buildChannelPrices(
  channels: SalesChannel[],
  baseSellingPrice: number
): ChannelPriceInput[] {
  const activeCh = channels.filter(c => c.isActive);
  return activeCh.map(ch => {
    let std = baseSellingPrice;
    let min = Math.round(baseSellingPrice * 0.95);

    if (ch.code === 'WHOLESALE') {
      std = Math.round(baseSellingPrice * 0.9);
      min = Math.round(baseSellingPrice * 0.85);
    } else if (ch.code === 'RETAIL') {
      std = baseSellingPrice;
      min = Math.round(baseSellingPrice * 0.93);
    } else if (ch.code === 'CUSTOMER') {
      std = baseSellingPrice;
      min = Math.round(baseSellingPrice * 0.97);
    }

    return {
      channelId: ch.id,
      channelName: ch.name,
      channelCode: ch.code,
      standardPrice: std,
      minimumPrice: min,
    };
  });
}

function createDraftSku(
  productName: string,
  channels: SalesChannel[],
  index: number,
  overrides?: Partial<Pick<SkuDraft, 'packSize' | 'unit' | 'mrp' | 'sellingPrice' | 'showPricing'>>
): SkuDraft {
  const packSize = overrides?.packSize ?? '';
  const sellingPrice = overrides?.sellingPrice ?? 0;
  const mrp = overrides?.mrp ?? 0;

  return {
    localId: `sku-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    packSize,
    skuCode: buildSkuCode(productName, packSize, index),
    isSkuCodeCustom: false,
    unit: overrides?.unit ?? 'pouch',
    mrp,
    sellingPrice,
    channelPrices: buildChannelPrices(channels, sellingPrice),
    hasCustomChannelPrices: false,
    showPricing: overrides?.showPricing ?? true,
  };
}

export const AddProductModal: React.FC<AddProductModalProps> = ({ isOpen, onClose }) => {
  const { addProduct, categories: dbCategories, salesChannels } = useDairy();

  const [name, setName] = useState('');
  const [categoryName, setCategoryName] = useState('');
  const [shelfLifeDays, setShelfLifeDays] = useState<number>(7);
  const [description, setDescription] = useState('');
  const [skuDrafts, setSkuDrafts] = useState<SkuDraft[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const activeCategories = dbCategories.filter(c => c.isActive);
  const categoryNames =
    activeCategories.length > 0
      ? activeCategories.map(c => c.name)
      : ['Fresh Milk & Curd', 'Paneer & Ghee', 'Sweets & Desserts', 'Beverages & Other'];

  useEffect(() => {
    if (categoryNames.length > 0 && !categoryName) {
      setCategoryName(categoryNames[0]);
    }
  }, [categoryNames, categoryName]);

  // Initialize first SKU card when modal opens, or sync active sales channels
  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);

    setSkuDrafts(prev => {
      if (prev.length === 0) {
        return [
          createDraftSku(name, salesChannels, 0, {
            packSize: '',
            unit: 'pouch',
            mrp: 0,
            sellingPrice: 0,
            showPricing: true,
          }),
        ];
      }

      return prev.map(sku => {
        if (sku.channelPrices.length > 0) return sku;
        return {
          ...sku,
          channelPrices: buildChannelPrices(salesChannels, sku.sellingPrice),
        };
      });
    });
  }, [isOpen, salesChannels]);

  const handleProductNameChange = (newName: string) => {
    setName(newName);
    setSkuDrafts(prev =>
      prev.map((sku, idx) =>
        sku.isSkuCodeCustom
          ? sku
          : { ...sku, skuCode: buildSkuCode(newName, sku.packSize, idx) }
      )
    );
  };

  const handleSkuFieldChange = (
    localId: string,
    field: keyof Pick<SkuDraft, 'packSize' | 'skuCode' | 'unit' | 'mrp' | 'sellingPrice'>,
    value: string | number
  ) => {
    setSkuDrafts(prev =>
      prev.map((sku, idx) => {
        if (sku.localId !== localId) return sku;

        if (field === 'packSize') {
          const nextPack = String(value);
          return {
            ...sku,
            packSize: nextPack,
            skuCode: sku.isSkuCodeCustom
              ? sku.skuCode
              : buildSkuCode(name, nextPack, idx),
          };
        }

        if (field === 'skuCode') {
          return {
            ...sku,
            skuCode: String(value).toUpperCase(),
            isSkuCodeCustom: String(value).trim().length > 0,
          };
        }

        if (field === 'sellingPrice') {
          const nextSell = Number(value) || 0;
          return {
            ...sku,
            sellingPrice: nextSell,
            channelPrices: sku.hasCustomChannelPrices
              ? sku.channelPrices
              : buildChannelPrices(salesChannels, nextSell),
          };
        }

        return { ...sku, [field]: value };
      })
    );
  };

  const handleChannelPriceChange = (
    localId: string,
    channelId: string,
    field: 'standardPrice' | 'minimumPrice',
    val: number
  ) => {
    setSkuDrafts(prev =>
      prev.map(sku => {
        if (sku.localId !== localId) return sku;
        return {
          ...sku,
          hasCustomChannelPrices: true,
          channelPrices: sku.channelPrices.map(cp =>
            cp.channelId === channelId ? { ...cp, [field]: val } : cp
          ),
        };
      })
    );
  };

  const handleToggleSkuPricing = (localId: string) => {
    setSkuDrafts(prev =>
      prev.map(sku =>
        sku.localId === localId ? { ...sku, showPricing: !sku.showPricing } : sku
      )
    );
  };

  const handleAddSku = (preset?: { packSize: string; unit: string }) => {
    setSkuDrafts(prev => {
      // If first SKU is completely untouched/empty and user clicked a preset, fill it directly
      if (
        preset &&
        prev.length === 1 &&
        !prev[0].packSize.trim() &&
        prev[0].mrp === 0 &&
        prev[0].sellingPrice === 0
      ) {
        return [
          {
            ...prev[0],
            packSize: preset.packSize,
            unit: preset.unit,
            skuCode: prev[0].isSkuCodeCustom
              ? prev[0].skuCode
              : buildSkuCode(name, preset.packSize, 0),
            showPricing: true,
          },
        ];
      }

      const nextIdx = prev.length;
      const last = prev[prev.length - 1];
      const nextPack = preset?.packSize || '';
      const nextUnit = preset?.unit || last?.unit || 'pouch';

      return [
        ...prev,
        createDraftSku(name, salesChannels, nextIdx, {
          packSize: nextPack,
          unit: nextUnit,
          mrp: 0,
          sellingPrice: 0,
          showPricing: true,
        }),
      ];
    });
  };

  const handleRemoveSku = (localId: string) => {
    setSkuDrafts(prev => {
      if (prev.length <= 1) return prev;
      return prev.filter(s => s.localId !== localId);
    });
  };

  const handleResetAndClose = () => {
    setName('');
    setDescription('');
    setShelfLifeDays(7);
    setSkuDrafts([]);
    setFormError(null);
    onClose();
  };

  const hasInvalidPricing = skuDrafts.some(sku =>
    sku.channelPrices.some(cp => cp.minimumPrice > cp.standardPrice)
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!name.trim()) {
      setFormError('Product Name is required.');
      return;
    }

    if (skuDrafts.length === 0) {
      setFormError('Please add at least one SKU / pack size.');
      return;
    }

    const seenCodes = new Set<string>();
    for (let i = 0; i < skuDrafts.length; i++) {
      const sku = skuDrafts[i];
      if (!sku.packSize.trim()) {
        setFormError(`SKU #${i + 1}: Pack Size / Variant is required.`);
        return;
      }
      if (!sku.skuCode.trim()) {
        setFormError(`SKU #${i + 1} (${sku.packSize}): SKU Code is required.`);
        return;
      }
      const normCode = sku.skuCode.trim().toUpperCase();
      if (seenCodes.has(normCode)) {
        setFormError(`Duplicate SKU Code "${normCode}". Each SKU must have a unique SKU code.`);
        return;
      }
      seenCodes.add(normCode);

      if (sku.mrp < 0 || sku.sellingPrice < 0) {
        setFormError(`SKU "${sku.packSize}": Prices must be non-negative.`);
        return;
      }

      for (const cp of sku.channelPrices) {
        if (cp.minimumPrice > cp.standardPrice) {
          setFormError(
            `SKU "${sku.packSize}" (${cp.channelName}): Minimum Price (₹${cp.minimumPrice}) cannot exceed Standard Price (₹${cp.standardPrice}).`
          );
          return;
        }
        if (cp.standardPrice < 0 || cp.minimumPrice < 0) {
          setFormError(
            `SKU "${sku.packSize}" (${cp.channelName}): Prices must be non-negative.`
          );
          return;
        }
      }
    }

    const primarySku = skuDrafts[0];

    setIsSubmitting(true);
    try {
      await addProduct({
        name: name.trim(),
        categoryName,
        packSize: primarySku.packSize.trim(),
        unit: primarySku.unit.trim() || 'pack',
        mrp: Number(primarySku.mrp),
        sellingPrice: Number(primarySku.sellingPrice),
        shelfLifeDays: Number(shelfLifeDays),
        description: description.trim() || undefined,
        skus: skuDrafts.map((sku, idx) => ({
          skuCode: sku.skuCode.trim().toUpperCase(),
          variantName: sku.packSize.trim(),
          packSize: sku.packSize.trim(),
          unit: sku.unit.trim() || 'pack',
          mrp: Number(sku.mrp),
          sellingPrice: Number(sku.sellingPrice),
          isDefault: idx === 0,
          channelPrices: sku.channelPrices.map(cp => ({
            channelId: cp.channelId,
            standardPrice: Number(cp.standardPrice),
            minimumPrice: Number(cp.minimumPrice),
          })),
        })),
      });

      handleResetAndClose();
    } catch (err: any) {
      setFormError(err.message || 'Failed to create product');
    } finally {
      setIsSubmitting(false);
    }
  };

  const priceValues = skuDrafts.map(s => s.sellingPrice).filter(p => p > 0);
  const minSell = priceValues.length > 0 ? Math.min(...priceValues) : 0;
  const maxSell = priceValues.length > 0 ? Math.max(...priceValues) : 0;

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleResetAndClose}
      title="Add New Dairy Product"
      subtitle="Register a parent dairy product with one or multiple SKUs / pack variants and channel pricing"
      maxWidth="3xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        {formError && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2 text-red-700 font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        {/* Product Name */}
        <div>
          <label className="block font-bold text-slate-700 mb-1">
            Product Name <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            required
            value={name}
            onChange={e => handleProductNameChange(e.target.value)}
            placeholder="e.g. Standard Cow Milk, Amrakhand"
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
          />
        </div>

        {/* Category & Shelf Life */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Category <span className="text-red-500">*</span>
            </label>
            <select
              value={categoryName}
              onChange={e => setCategoryName(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
            >
              {categoryNames.map(c => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Expiry / Shelf Life (Days) <span className="text-red-500">*</span>
            </label>
            <input
              type="number"
              min="1"
              required
              value={shelfLifeDays}
              onChange={e => setShelfLifeDays(parseInt(e.target.value) || 1)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
            />
            <span className="text-[10px] text-slate-500 mt-0.5 block">
              Days from production to auto-calculate batch expiry
            </span>
          </div>
        </div>

        {/* Multi-SKU Variants Section */}
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-blue-600" />
                <span className="font-bold text-slate-900 text-xs">
                  Pack Variants / SKUs ({skuDrafts.length})
                </span>
              </div>
              <span className="text-[10px] text-slate-500 block mt-0.5">
                Add one or multiple pack sizes (e.g. 250 GM, 500 GM, 1 KG) with individual MRP &amp; channel prices.
              </span>
            </div>

            <button
              type="button"
              onClick={() => handleAddSku()}
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1 shadow-2xs transition-colors shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Another SKU</span>
            </button>
          </div>

          {/* Quick-Add Pack Presets */}
          <div className="flex items-center gap-1.5 flex-wrap pt-1">
            <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mr-0.5">
              Quick Add:
            </span>
            {PACK_PRESETS.map(preset => {
              const alreadyAdded = skuDrafts.some(
                s => s.packSize.trim().toUpperCase() === preset.packSize.toUpperCase()
              );
              return (
                <button
                  key={preset.label}
                  type="button"
                  disabled={alreadyAdded}
                  onClick={() => handleAddSku({ packSize: preset.packSize, unit: preset.unit })}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition-colors ${
                    alreadyAdded
                      ? 'bg-slate-200 text-slate-400 border-slate-200 cursor-not-allowed'
                      : 'bg-white hover:bg-blue-50 text-blue-700 border-blue-200'
                  }`}
                >
                  + {preset.label}
                </button>
              );
            })}
          </div>

          {/* SKU Cards */}
          <div className="space-y-3">
            {skuDrafts.map((sku, idx) => {
              const skuHasPricingError = sku.channelPrices.some(
                cp => cp.minimumPrice > cp.standardPrice
              );
              return (
                <div
                  key={sku.localId}
                  className={`bg-white border rounded-xl p-3 space-y-3 transition-colors ${
                    skuHasPricingError
                      ? 'border-red-300 ring-1 ring-red-200'
                      : 'border-slate-200'
                  }`}
                >
                  {/* Card Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-mono-numbers font-bold text-[10px]">
                        SKU #{idx + 1}
                      </span>
                      {sku.packSize && (
                        <span className="text-xs font-bold text-slate-800">
                          {sku.packSize}
                        </span>
                      )}
                      {skuHasPricingError && (
                        <span className="text-[10px] font-bold text-red-600 inline-flex items-center gap-0.5">
                          <AlertTriangle className="w-3 h-3" /> Invalid channel price
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleToggleSkuPricing(sku.localId)}
                        className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
                      >
                        <span>Channel Pricing ({sku.channelPrices.length})</span>
                        {sku.showPricing ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>

                      {skuDrafts.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveSku(sku.localId)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                          title="Remove this SKU"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* SKU Fields */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                    <div className="col-span-2 sm:col-span-1">
                      <label className="block font-bold text-slate-700 mb-1 text-[11px]">
                        Pack Size <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={sku.packSize}
                        onChange={e =>
                          handleSkuFieldChange(sku.localId, 'packSize', e.target.value)
                        }
                        placeholder="e.g. 500 GM"
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-slate-700 mb-1 text-[11px]">
                        SKU Code <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={sku.skuCode}
                        onChange={e =>
                          handleSkuFieldChange(sku.localId, 'skuCode', e.target.value)
                        }
                        placeholder="e.g. SHB-500GM"
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-800 uppercase focus:bg-white focus:border-blue-600 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-slate-700 mb-1 text-[11px]">
                        Container <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={sku.unit}
                        onChange={e =>
                          handleSkuFieldChange(sku.localId, 'unit', e.target.value)
                        }
                        placeholder="pouch, tub"
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-slate-700 mb-1 text-[11px]">
                        MRP (₹) <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        required
                        value={sku.mrp > 0 ? sku.mrp : ''}
                        onChange={e =>
                          handleSkuFieldChange(
                            sku.localId,
                            'mrp',
                            parseFloat(e.target.value) || 0
                          )
                        }
                        placeholder="0"
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono-numbers font-bold text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-slate-700 mb-1 text-[11px]">
                        Selling Price (₹) <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        required
                        value={sku.sellingPrice > 0 ? sku.sellingPrice : ''}
                        onChange={e =>
                          handleSkuFieldChange(
                            sku.localId,
                            'sellingPrice',
                            parseFloat(e.target.value) || 0
                          )
                        }
                        placeholder="0"
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono-numbers font-bold text-blue-700 focus:bg-white focus:border-blue-600 focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Per-SKU Sales Channel Pricing Table */}
                  {sku.showPricing && sku.channelPrices.length > 0 && (
                    <div className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50/70">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-100 text-slate-700 font-semibold border-b border-slate-200 text-[10px]">
                          <tr>
                            <th className="py-1.5 px-3">Sales Channel</th>
                            <th className="py-1.5 px-3 text-right">Standard Price (₹)</th>
                            <th className="py-1.5 px-3 text-right">Minimum Price (₹)</th>
                            <th className="py-1.5 px-3 text-center">Validation</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 bg-white">
                          {sku.channelPrices.map(cp => {
                            const isInvalid = cp.minimumPrice > cp.standardPrice;
                            return (
                              <tr
                                key={cp.channelId}
                                className={isInvalid ? 'bg-red-50/50' : 'hover:bg-slate-50/70'}
                              >
                                <td className="py-1.5 px-3 font-semibold text-slate-800">
                                  {cp.channelName}
                                  <span className="ml-1 text-[9px] font-mono text-slate-400 font-normal">
                                    ({cp.channelCode})
                                  </span>
                                </td>
                                <td className="py-1.5 px-3 text-right">
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.5"
                                    required
                                    value={cp.standardPrice > 0 ? cp.standardPrice : ''}
                                    onChange={e =>
                                      handleChannelPriceChange(
                                        sku.localId,
                                        cp.channelId,
                                        'standardPrice',
                                        parseFloat(e.target.value) || 0
                                      )
                                    }
                                    placeholder="0"
                                    className="w-24 px-2 py-1 bg-white border border-slate-300 rounded text-xs font-mono-numbers text-right font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
                                  />
                                </td>
                                <td className="py-1.5 px-3 text-right">
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.5"
                                    required
                                    value={cp.minimumPrice > 0 ? cp.minimumPrice : ''}
                                    onChange={e =>
                                      handleChannelPriceChange(
                                        sku.localId,
                                        cp.channelId,
                                        'minimumPrice',
                                        parseFloat(e.target.value) || 0
                                      )
                                    }
                                    placeholder="0"
                                    className={`w-24 px-2 py-1 bg-white border rounded text-xs font-mono-numbers text-right font-semibold focus:outline-none ${
                                      isInvalid
                                        ? 'border-red-500 text-red-700 bg-red-50'
                                        : 'border-slate-300 text-slate-800 focus:border-blue-600'
                                    }`}
                                  />
                                </td>
                                <td className="py-1.5 px-3 text-center">
                                  {isInvalid ? (
                                    <span className="text-[10px] font-bold text-red-600 inline-flex items-center gap-0.5">
                                      <AlertTriangle className="w-3 h-3" /> Min &gt; Std
                                    </span>
                                  ) : (
                                    <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                                      Valid
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Description */}
        <div>
          <label className="block font-bold text-slate-700 mb-1">Description / Notes</label>
          <textarea
            rows={2}
            value={description}
            onChange={e => setDescription(e.target.value)}
            placeholder="e.g. Pasteurized and homogenized fresh cow milk, 3.5% Fat, 8.5% SNF."
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
          />
        </div>

        {/* Live Preview Card */}
        <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold shrink-0">
              <Package className="w-4 h-4" />
            </div>
            <div>
              <p className="font-bold text-slate-900 text-xs">
                {name || 'Product Preview'}
              </p>
              <p className="text-[10px] text-slate-500">
                {categoryName} &bull; {skuDrafts.length} SKU{skuDrafts.length !== 1 ? 's' : ''} (
                {skuDrafts.map(s => s.packSize || 'Pack').join(', ')}) &bull; Shelf Life:{' '}
                {shelfLifeDays} days
              </p>
            </div>
          </div>
          {priceValues.length > 0 && (
            <div className="text-right shrink-0">
              <span className="text-xs font-bold text-blue-700 font-mono-numbers">
                {minSell === maxSell ? `₹${minSell}` : `₹${minSell} – ₹${maxSell}`}
              </span>
              <span className="block text-[9px] text-slate-500">
                Selling Price
              </span>
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
          <button
            type="button"
            onClick={handleResetAndClose}
            className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 bg-slate-100 rounded-xl"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting || !name.trim() || hasInvalidPricing}
            className="px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 active:bg-blue-800 disabled:opacity-50 rounded-xl shadow-xs flex items-center gap-1.5"
          >
            <Check className="w-4 h-4" />
            <span>
              {isSubmitting
                ? 'Saving...'
                : `Save Product (${skuDrafts.length} SKU${skuDrafts.length !== 1 ? 's' : ''})`}
            </span>
          </button>
        </div>
      </form>
    </Modal>
  );
};
