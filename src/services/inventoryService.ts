import { supabase } from '../lib/supabase';
import { Batch, BatchStatus, StockMovement, MovementType } from '../types/dairy';
import { generateBatchNumber } from '../utils/batchNumber';
import { getEffectiveOrgId } from './orgService';

export { generateBatchNumber };

export const inventoryService = {
  async fetchBatches(): Promise<Batch[]> {
    const { data: batchesData, error } = await supabase
      .from('batches')
      .select(`
        id,
        batch_number,
        product_sku_id,
        production_date,
        expiry_date,
        status,
        notes,
        produced_quantity,
        product_skus(
          pack_size,
          unit,
          products(id, name)
        ),
        batch_stock(
          quantity_on_hand,
          quantity_reserved,
          locations(name)
        )
      `)
      .order('production_date', { ascending: false });

    if (error) throw error;

    // Fetch authoritative sold quantities across all invoiced line items for each batch
    const { data: invoiceItems } = await supabase
      .from('invoice_items')
      .select('batch_id, quantity');

    const soldMap: Record<string, number> = {};
    if (invoiceItems) {
      invoiceItems.forEach((it: any) => {
        if (it.batch_id) {
          soldMap[it.batch_id] = (soldMap[it.batch_id] || 0) + Number(it.quantity || 0);
        }
      });
    }

    return (batchesData || []).map((b: any): Batch => {
      const prod = b.product_skus?.products;
      const stock = b.batch_stock?.[0];
      const onHand = Number(stock?.quantity_on_hand || 0);
      const reserved = Number(stock?.quantity_reserved || 0);
      const available = Math.max(0, onHand - reserved);
      const sold = soldMap[b.id] || 0;
      const produced = Number(b.produced_quantity || (onHand + sold));

      return {
        id: b.id,
        batchNumber: b.batch_number,
        productId: prod?.id || b.product_sku_id,
        skuId: b.product_sku_id,
        productName: prod?.name || 'Dairy Product',
        unit: b.product_skus?.pack_size ? `${b.product_skus.pack_size} ${b.product_skus.unit || 'pack'}` : 'pack',
        productionDate: b.production_date,
        expiryDate: b.expiry_date,
        producedQty: produced,
        soldQty: sold,
        returnedQty: 0,
        damagedQty: 0,
        availableQty: available,
        status: (available <= 0 && b.status === 'active' ? 'exhausted' : b.status) as BatchStatus,
        notes: b.notes || undefined,
      };
    });
  },

  async fetchStockMovements(): Promise<StockMovement[]> {
    const { data: txs, error } = await supabase
      .from('inventory_transactions')
      .select(`
        id,
        transaction_type,
        quantity,
        reference_type,
        notes,
        transaction_at,
        locations(name),
        batches(batch_number),
        product_skus(
          products(id, name)
        )
      `)
      .order('transaction_at', { ascending: false })
      .limit(100);

    if (error) throw error;

    return (txs || []).map((t: any): StockMovement => {
      const prod = t.product_skus?.products;
      const dateObj = new Date(t.transaction_at);

      return {
        id: t.id,
        date: dateObj.toISOString().split('T')[0],
        time: dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        type: (t.transaction_type || 'production') as MovementType,
        productId: prod?.id || 'prod-1',
        productName: prod?.name || 'Dairy Product',
        batchNumber: t.batches?.batch_number || 'BATCH-STD',
        quantity: Number(t.quantity),
        fromLocation: t.quantity < 0 ? (t.locations?.name || 'Cold Storage') : 'Production Line',
        toLocation: t.quantity > 0 ? (t.locations?.name || 'Cold Storage') : 'Retail Customer',
        reference: t.reference_type || 'MANUAL',
        user: 'Plant Manager',
      };
    });
  },

  async createBatch(params: {
    productId: string;
    skuId?: string;
    producedQty: number;
    productionDate: string;
    expiryDate: string;
    notes?: string;
  }): Promise<Batch> {
    const orgId = await getEffectiveOrgId();

    // Query active warehouse location for organization
    const { data: loc } = await supabase
      .from('locations')
      .select('id')
      .eq('organization_id', orgId)
      .limit(1)
      .maybeSingle();

    const locId = loc?.id;
    if (!locId) {
      throw new Error('No storage location configured for this organization');
    }

    // Resolve specific SKU, default SKU, or first active SKU for product
    let skuId: string | undefined = params.skuId;
    let prodName = 'Dairy Product';
    let skuRecord: any = null;

    if (skuId) {
      const { data: specificSku } = await supabase
        .from('product_skus')
        .select('id, pack_size, unit, variant_name, products(name)')
        .eq('id', skuId)
        .maybeSingle();
      if (specificSku) {
        skuRecord = specificSku;
        prodName = (specificSku as any)?.products?.name || 'Dairy Product';
      }
    }

    if (!skuRecord) {
      const { data: sku } = await supabase
        .from('product_skus')
        .select('id, pack_size, unit, variant_name, products(name)')
        .eq('product_id', params.productId)
        .eq('is_default', true)
        .maybeSingle();

      if (sku?.id) {
        skuId = sku.id;
        skuRecord = sku;
        prodName = (sku as any)?.products?.name || 'Dairy Product';
      } else {
        const { data: anySku } = await supabase
          .from('product_skus')
          .select('id, pack_size, unit, variant_name, products(name)')
          .eq('product_id', params.productId)
          .limit(1)
          .maybeSingle();
        skuId = anySku?.id;
        skuRecord = anySku;
        prodName = (anySku as any)?.products?.name || 'Dairy Product';
      }
    }

    if (!skuId) {
      throw new Error('No SKU found for product ' + params.productId);
    }

    // Batch code formula: [MonthCode][DD][YYYY] (e.g. JA302026, March=MH, May=MY, June=JE, July=JY)
    const baseBatchNumber = generateBatchNumber(params.productionDate);

    // Check existing batches to prevent duplicate key collisions for multiple batches on same day
    let batchNumber = baseBatchNumber;
    const { data: existingBatches } = await supabase
      .from('batches')
      .select('batch_number')
      .eq('organization_id', orgId)
      .ilike('batch_number', `${baseBatchNumber}%`);

    if (existingBatches && existingBatches.length > 0) {
      const existingSet = new Set(existingBatches.map(b => b.batch_number.toUpperCase()));
      if (existingSet.has(baseBatchNumber.toUpperCase())) {
        let counter = 2;
        while (existingSet.has(`${baseBatchNumber}-${String(counter).padStart(2, '0')}`)) {
          counter++;
        }
        batchNumber = `${baseBatchNumber}-${String(counter).padStart(2, '0')}`;
      }
    }

    // 1. Insert batch
    const { data: newBatch, error: bErr } = await supabase
      .from('batches')
      .insert({
        organization_id: orgId,
        product_sku_id: skuId,
        batch_number: batchNumber,
        production_date: params.productionDate,
        expiry_date: params.expiryDate,
        status: 'active',
        produced_quantity: params.producedQty,
        notes: params.notes || null,
      })
      .select()
      .single();

    if (bErr) throw bErr;

    // 2. Insert batch stock
    await supabase.from('batch_stock').insert({
      batch_id: newBatch.id,
      location_id: locId,
      quantity_on_hand: params.producedQty,
      quantity_reserved: 0,
    });

    // 3. Insert inventory transaction
    await supabase.from('inventory_transactions').insert({
      organization_id: orgId,
      location_id: locId,
      product_sku_id: skuId,
      batch_id: newBatch.id,
      transaction_type: 'production',
      quantity: params.producedQty,
      reference_type: 'production_run',
      notes: params.notes || 'Finished goods batch registration',
    });

    return {
      id: newBatch.id,
      batchNumber,
      productId: params.productId,
      skuId,
      productName: prodName,
      unit: skuRecord ? `${skuRecord.variant_name || skuRecord.pack_size} ${skuRecord.unit || ''}`.trim() : 'pack',
      productionDate: params.productionDate,
      expiryDate: params.expiryDate,
      producedQty: params.producedQty,
      soldQty: 0,
      returnedQty: 0,
      damagedQty: 0,
      availableQty: params.producedQty,
      status: 'active',
      notes: params.notes,
    };
  },

  async updateBatch(batchId: string, params: {
    batchNumber?: string;
    productionDate?: string;
    expiryDate?: string;
    producedQty?: number;
    availableQty?: number;
    status?: BatchStatus;
    notes?: string;
  }): Promise<void> {
    const batchUpdates: Record<string, any> = {
      updated_at: new Date().toISOString(),
    };

    if (params.batchNumber !== undefined) batchUpdates.batch_number = params.batchNumber.trim();
    if (params.productionDate !== undefined) batchUpdates.production_date = params.productionDate;
    if (params.expiryDate !== undefined) batchUpdates.expiry_date = params.expiryDate;
    if (params.status !== undefined) batchUpdates.status = params.status;
    if (params.notes !== undefined) batchUpdates.notes = params.notes.trim();
    if (params.producedQty !== undefined) batchUpdates.produced_quantity = params.producedQty;

    const { error: bErr } = await supabase
      .from('batches')
      .update(batchUpdates)
      .eq('id', batchId);

    if (bErr) throw bErr;

    // If availableQty is adjusted, update batch_stock
    if (params.availableQty !== undefined) {
      const { data: stockRows } = await supabase
        .from('batch_stock')
        .select('location_id, quantity_reserved')
        .eq('batch_id', batchId);

      if (stockRows && stockRows.length > 0) {
        const reserved = Number(stockRows[0].quantity_reserved || 0);
        const newOnHand = Math.max(0, params.availableQty + reserved);
        await supabase
          .from('batch_stock')
          .update({
            quantity_on_hand: newOnHand,
            updated_at: new Date().toISOString(),
          })
          .eq('batch_id', batchId);
      }
    }
  }
};
