import { supabase } from '../lib/supabase';
import { Batch, BatchStatus, StockMovement, MovementType } from '../types/dairy';
import { generateBatchNumber } from '../utils/batchNumber';
import { getEffectiveOrgId } from './orgService';

export { generateBatchNumber };

function buildPackTag(sku: { variant_name?: string; pack_size?: string; sku_code?: string } | null | undefined): string {
  const raw = (sku?.variant_name || sku?.pack_size || sku?.sku_code || 'PACK')
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/[^A-Z0-9]/g, '');
  return raw.slice(0, 8) || 'PACK';
}

async function resolveUniqueBatchNumber(orgId: string, candidate: string): Promise<string> {
  const clean = candidate.toUpperCase();
  const { data: existingBatches } = await supabase
    .from('batches')
    .select('batch_number')
    .eq('organization_id', orgId)
    .ilike('batch_number', `${clean}%`);

  if (!existingBatches || existingBatches.length === 0) {
    return clean;
  }

  const existingSet = new Set(existingBatches.map(b => b.batch_number.toUpperCase()));
  if (!existingSet.has(clean)) {
    return clean;
  }

  let counter = 2;
  while (existingSet.has(`${clean}-${String(counter).padStart(2, '0')}`)) {
    counter++;
  }
  return `${clean}-${String(counter).padStart(2, '0')}`;
}

async function resolveUniqueRunNumber(orgId: string, baseBatchNumber: string): Promise<string> {
  const clean = baseBatchNumber.toUpperCase();
  const [{ data: existingRuns }, { data: existingBatches }] = await Promise.all([
    supabase
      .from('production_runs')
      .select('production_number')
      .eq('organization_id', orgId)
      .ilike('production_number', `${clean}%`),
    supabase
      .from('batches')
      .select('batch_number')
      .eq('organization_id', orgId)
      .ilike('batch_number', `${clean}%`),
  ]);

  const existingSet = new Set<string>();
  (existingRuns || []).forEach(r => existingSet.add(r.production_number.toUpperCase()));
  (existingBatches || []).forEach(b => existingSet.add(b.batch_number.toUpperCase()));

  if (!existingSet.has(clean)) {
    return clean;
  }

  let counter = 2;
  while (
    existingSet.has(`${clean}-${String(counter).padStart(2, '0')}`) ||
    Array.from(existingSet).some(n => n.startsWith(`${clean}-${String(counter).padStart(2, '0')}-`))
  ) {
    counter++;
  }
  return `${clean}-${String(counter).padStart(2, '0')}`;
}

export const inventoryService = {
  async fetchBatches(): Promise<Batch[]> {
    const { data: batchesData, error } = await supabase
      .from('batches')
      .select(`
        id,
        batch_number,
        production_run_id,
        product_sku_id,
        production_date,
        expiry_date,
        status,
        notes,
        produced_quantity,
        production_runs(
          id,
          production_number,
          notes
        ),
        product_skus(
          id,
          sku_code,
          variant_name,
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
      const variantLabel = b.product_skus?.variant_name || b.product_skus?.pack_size;

      return {
        id: b.id,
        batchNumber: b.batch_number,
        productionRunId: b.production_run_id || undefined,
        runNumber: b.production_runs?.production_number || undefined,
        productId: prod?.id || b.product_sku_id,
        skuId: b.product_sku_id,
        variantName: variantLabel || undefined,
        packSize: b.product_skus?.pack_size || undefined,
        productName: prod?.name || 'Dairy Product',
        unit: variantLabel ? `${variantLabel}` : (b.product_skus?.unit || 'pack'),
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

  async createDistributedBatches(params: {
    productId: string;
    totalProductionQty?: number;
    totalProductionUnit?: string;
    productionDate: string;
    expiryDate: string;
    notes?: string;
    distributions: { skuId: string; quantity: number }[];
  }): Promise<Batch[]> {
    const validDistributions = params.distributions.filter(d => d.skuId && d.quantity > 0);
    if (validDistributions.length === 0) {
      throw new Error('Please enter packet quantity for at least one packing size (SKU).');
    }

    const orgId = await getEffectiveOrgId();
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

    // Fetch SKU metadata for all selected SKUs
    const skuIds = validDistributions.map(d => d.skuId);
    const { data: skuRows, error: skuErr } = await supabase
      .from('product_skus')
      .select('id, sku_code, variant_name, pack_size, unit, products(id, name)')
      .in('id', skuIds);

    if (skuErr) throw skuErr;
    const skuMap: Record<string, any> = {};
    (skuRows || []).forEach(s => {
      skuMap[s.id] = s;
    });

    const baseBatchNumber = generateBatchNumber(params.productionDate);
    const runNumber = await resolveUniqueRunNumber(orgId, baseBatchNumber);

    const totalInfo = params.totalProductionQty && params.totalProductionQty > 0
      ? `Total Production: ${params.totalProductionQty} ${params.totalProductionUnit || 'KG'}`
      : '';
    const runNotes = [totalInfo, params.notes].filter(Boolean).join(' | ') || null;

    // 1. Create parent production_runs record to group all distributed SKUs together
    const { data: prodRun, error: prErr } = await supabase
      .from('production_runs')
      .insert({
        organization_id: orgId,
        location_id: locId,
        production_number: runNumber,
        production_date: params.productionDate,
        status: 'completed',
        notes: runNotes,
      })
      .select('id, production_number')
      .single();

    if (prErr) throw prErr;

    const createdBatches: Batch[] = [];
    const isMultiSku = validDistributions.length > 1;

    for (const dist of validDistributions) {
      const skuRecord = skuMap[dist.skuId];
      const prodName = skuRecord?.products?.name || 'Dairy Product';
      const variantLabel = skuRecord?.variant_name || skuRecord?.pack_size || 'pack';

      const candidateBatchNum = isMultiSku
        ? `${runNumber}-${buildPackTag(skuRecord)}`
        : runNumber;
      const batchNumber = await resolveUniqueBatchNumber(orgId, candidateBatchNum);

      // Insert production_run_items
      await supabase.from('production_run_items').insert({
        production_run_id: prodRun.id,
        product_sku_id: dist.skuId,
        planned_quantity: dist.quantity,
        produced_quantity: dist.quantity,
      });

      // Insert batch
      const { data: newBatch, error: bErr } = await supabase
        .from('batches')
        .insert({
          organization_id: orgId,
          product_sku_id: dist.skuId,
          production_run_id: prodRun.id,
          batch_number: batchNumber,
          production_date: params.productionDate,
          expiry_date: params.expiryDate,
          status: 'active',
          produced_quantity: dist.quantity,
          notes: runNotes,
        })
        .select()
        .single();

      if (bErr) throw bErr;

      // Insert batch stock
      await supabase.from('batch_stock').insert({
        batch_id: newBatch.id,
        location_id: locId,
        quantity_on_hand: dist.quantity,
        quantity_reserved: 0,
      });

      // Insert inventory transaction
      await supabase.from('inventory_transactions').insert({
        organization_id: orgId,
        location_id: locId,
        product_sku_id: dist.skuId,
        batch_id: newBatch.id,
        transaction_type: 'production',
        quantity: dist.quantity,
        reference_type: 'production_run',
        reference_id: prodRun.id,
        notes: runNotes || `Finished goods batch (${variantLabel}) registration`,
      });

      createdBatches.push({
        id: newBatch.id,
        batchNumber,
        productionRunId: prodRun.id,
        runNumber: prodRun.production_number,
        productId: params.productId,
        skuId: dist.skuId,
        variantName: variantLabel,
        packSize: skuRecord?.pack_size || undefined,
        productName: prodName,
        unit: variantLabel,
        productionDate: params.productionDate,
        expiryDate: params.expiryDate,
        producedQty: dist.quantity,
        soldQty: 0,
        returnedQty: 0,
        damagedQty: 0,
        availableQty: dist.quantity,
        status: 'active',
        notes: runNotes || undefined,
      });
    }

    return createdBatches;
  },

  async createBatch(params: {
    productId: string;
    skuId?: string;
    producedQty: number;
    productionDate: string;
    expiryDate: string;
    notes?: string;
  }): Promise<Batch> {
    let skuId = params.skuId;
    if (!skuId) {
      const { data: sku } = await supabase
        .from('product_skus')
        .select('id')
        .eq('product_id', params.productId)
        .eq('is_default', true)
        .maybeSingle();

      if (sku?.id) {
        skuId = sku.id;
      } else {
        const { data: anySku } = await supabase
          .from('product_skus')
          .select('id')
          .eq('product_id', params.productId)
          .limit(1)
          .maybeSingle();
        skuId = anySku?.id;
      }
    }

    if (!skuId) {
      throw new Error('No SKU found for product ' + params.productId);
    }

    const created = await this.createDistributedBatches({
      productId: params.productId,
      productionDate: params.productionDate,
      expiryDate: params.expiryDate,
      notes: params.notes,
      distributions: [{ skuId, quantity: params.producedQty }],
    });

    return created[0];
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
  },

  async updateBatchDistribution(params: {
    primaryBatchId: string;
    productId: string;
    productionRunId?: string;
    baseBatchNumber: string;
    productionDate: string;
    expiryDate: string;
    status: BatchStatus;
    notes?: string;
    skuUpdates: {
      batchId?: string;
      skuId: string;
      producedQty: number;
      availableQty: number;
      batchNumber?: string;
    }[];
  }): Promise<void> {
    const orgId = await getEffectiveOrgId();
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

    let runId = params.productionRunId;
    const hasNewSku = params.skuUpdates.some(u => !u.batchId && u.producedQty > 0);
    const totalBatchCount = params.skuUpdates.filter(u => u.batchId || u.producedQty > 0).length;

    // Ensure a production_run exists when multiple SKUs are distributed
    if (!runId && (hasNewSku || totalBatchCount > 1)) {
      const runNum = await resolveUniqueRunNumber(orgId, params.baseBatchNumber.split('-')[0] || params.baseBatchNumber);
      const { data: newRun, error: rErr } = await supabase
        .from('production_runs')
        .insert({
          organization_id: orgId,
          location_id: locId,
          production_number: runNum,
          production_date: params.productionDate,
          status: 'completed',
          notes: params.notes || null,
        })
        .select('id')
        .single();

      if (rErr) throw rErr;
      runId = newRun.id;

      // Link primary batch to this run
      await supabase
        .from('batches')
        .update({ production_run_id: runId })
        .eq('id', params.primaryBatchId);
    }

    if (runId) {
      await supabase
        .from('production_runs')
        .update({
          production_date: params.productionDate,
          notes: params.notes || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', runId);
    }

    // Fetch SKU metadata for any newly added SKUs
    const newSkuIds = params.skuUpdates.filter(u => !u.batchId && u.producedQty > 0).map(u => u.skuId);
    const skuMap: Record<string, any> = {};
    if (newSkuIds.length > 0) {
      const { data: skuRows } = await supabase
        .from('product_skus')
        .select('id, sku_code, variant_name, pack_size')
        .in('id', newSkuIds);
      (skuRows || []).forEach(s => {
        skuMap[s.id] = s;
      });
    }

    const cleanBase = params.baseBatchNumber.trim().toUpperCase().split('-')[0] || params.baseBatchNumber.trim().toUpperCase();

    for (const item of params.skuUpdates) {
      if (item.batchId) {
        // Update existing SKU batch
        const updatePayload: Record<string, any> = {
          production_date: params.productionDate,
          expiry_date: params.expiryDate,
          produced_quantity: item.producedQty,
          status: item.availableQty <= 0 && params.status === 'active' ? 'exhausted' : params.status,
          notes: params.notes || null,
          updated_at: new Date().toISOString(),
        };
        if (item.batchNumber && totalBatchCount === 1) {
          updatePayload.batch_number = item.batchNumber.trim().toUpperCase();
        }
        if (runId) {
          updatePayload.production_run_id = runId;
        }

        const { error: uErr } = await supabase
          .from('batches')
          .update(updatePayload)
          .eq('id', item.batchId);
        if (uErr) throw uErr;

        const { data: stockRows } = await supabase
          .from('batch_stock')
          .select('quantity_reserved')
          .eq('batch_id', item.batchId);

        if (stockRows && stockRows.length > 0) {
          const reserved = Number(stockRows[0].quantity_reserved || 0);
          const newOnHand = Math.max(0, item.availableQty + reserved);
          await supabase
            .from('batch_stock')
            .update({
              quantity_on_hand: newOnHand,
              updated_at: new Date().toISOString(),
            })
            .eq('batch_id', item.batchId);
        }
      } else if (item.producedQty > 0) {
        // Insert new SKU batch row in this distribution
        const skuMeta = skuMap[item.skuId];
        const batchNum = await resolveUniqueBatchNumber(orgId, `${cleanBase}-${buildPackTag(skuMeta)}`);

        if (runId) {
          await supabase.from('production_run_items').insert({
            production_run_id: runId,
            product_sku_id: item.skuId,
            planned_quantity: item.producedQty,
            produced_quantity: item.producedQty,
          });
        }

        const { data: insertedBatch, error: insErr } = await supabase
          .from('batches')
          .insert({
            organization_id: orgId,
            product_sku_id: item.skuId,
            production_run_id: runId || null,
            batch_number: batchNum,
            production_date: params.productionDate,
            expiry_date: params.expiryDate,
            status: item.availableQty <= 0 && params.status === 'active' ? 'exhausted' : params.status,
            produced_quantity: item.producedQty,
            notes: params.notes || null,
          })
          .select()
          .single();

        if (insErr) throw insErr;

        await supabase.from('batch_stock').insert({
          batch_id: insertedBatch.id,
          location_id: locId,
          quantity_on_hand: item.availableQty,
          quantity_reserved: 0,
        });

        await supabase.from('inventory_transactions').insert({
          organization_id: orgId,
          location_id: locId,
          product_sku_id: item.skuId,
          batch_id: insertedBatch.id,
          transaction_type: 'production',
          quantity: item.producedQty,
          reference_type: 'production_run',
          reference_id: runId || null,
          notes: params.notes || 'Added SKU distribution to batch',
        });
      }
    }
  },

  async deleteBatch(batchId: string): Promise<void> {
    const { error } = await supabase.rpc('delete_production_batch', {
      p_batch_id: batchId,
    });
    if (error) {
      throw new Error(error.message || 'Failed to delete batch');
    }
  }
};
