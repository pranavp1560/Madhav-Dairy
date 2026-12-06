import { supabase } from '../lib/supabase';
import { RawMaterial, RawMaterialMovement, RawMaterialMovementType } from '../types/dairy';
import { getEffectiveOrgId } from './orgService';

export const rawMaterialService = {
  async fetchRawMaterials(): Promise<RawMaterial[]> {
    const { data: rms, error } = await supabase
      .from('raw_materials')
      .select(`
        id,
        name,
        name_mr,
        name_hi,
        unit,
        min_stock_threshold,
        cost_per_unit,
        raw_material_categories(name),
        suppliers(name)
      `)
      .order('name');

    if (error) throw error;

    // Fetch live calculated stock from view_raw_material_stock
    const { data: stockSummary } = await supabase
      .from('view_raw_material_stock')
      .select('raw_material_id, current_stock');

    const stockMap: Record<string, number> = {};
    if (stockSummary) {
      stockSummary.forEach((s: any) => {
        stockMap[s.raw_material_id] = Number(s.current_stock || 0);
      });
    }

    return (rms || []).map((r: any): RawMaterial => {
      const stock = stockMap[r.id] !== undefined ? stockMap[r.id] : 0;
      const minThresh = Number(r.min_stock_threshold || 0);

      let status: 'healthy' | 'low_stock' | 'out_of_stock' = 'healthy';
      if (stock <= 0) status = 'out_of_stock';
      else if (stock < minThresh) status = 'low_stock';

      return {
        id: r.id,
        name: r.name,
        nameMr: r.name_mr,
        nameHi: r.name_hi,
        category: (r as any).raw_material_categories?.name || 'Dairy Inward',
        unit: r.unit,
        currentStock: stock,
        minStockThreshold: minThresh,
        costPerUnit: Number(r.cost_per_unit || 0),
        supplier: (r as any).suppliers?.name || 'Local Farmer Society',
        status,
        lastRestockedDate: new Date().toISOString().split('T')[0],
      };
    });
  },

  async resolveCategoryId(orgId: string, categoryName?: string): Promise<{ id: string; name: string }> {
    const cleanCat = (categoryName || 'Dairy Inward').trim();

    // 1. Try exact/case-insensitive match in organization
    const { data: existing } = await supabase
      .from('raw_material_categories')
      .select('id, name')
      .eq('organization_id', orgId)
      .ilike('name', cleanCat)
      .limit(1)
      .maybeSingle();

    if (existing?.id) return { id: existing.id, name: existing.name };

    // 2. Create category if it doesn't exist yet
    const { data: createdCat, error: catErr } = await supabase
      .from('raw_material_categories')
      .insert({
        organization_id: orgId,
        name: cleanCat,
        is_active: true,
      })
      .select('id, name')
      .single();

    if (!catErr && createdCat?.id) {
      return { id: createdCat.id, name: createdCat.name };
    }

    // 3. Fallback to any active category in org
    const { data: fallback } = await supabase
      .from('raw_material_categories')
      .select('id, name')
      .eq('organization_id', orgId)
      .limit(1)
      .maybeSingle();

    if (fallback?.id) return { id: fallback.id, name: fallback.name };

    throw new Error('Unable to resolve raw material category');
  },

  async createRawMaterial(data: {
    name: string;
    category?: string;
    unit?: string;
    costPerUnit?: number;
    minStockThreshold?: number;
    supplier?: string;
  }): Promise<RawMaterial> {
    const cleanName = data.name.trim();
    if (!cleanName) throw new Error('Material name is required');

    const orgId = await getEffectiveOrgId();
    const resolvedCat = await this.resolveCategoryId(orgId, data.category);

    // Prevent duplicate name in same org
    const { data: dupCheck } = await supabase
      .from('raw_materials')
      .select('id, name, name_mr, unit, min_stock_threshold, cost_per_unit, raw_material_categories(name)')
      .eq('organization_id', orgId)
      .ilike('name', cleanName)
      .limit(1)
      .maybeSingle();

    if (dupCheck?.id) {
      return {
        id: dupCheck.id,
        name: dupCheck.name,
        nameMr: dupCheck.name_mr,
        category: (dupCheck as any).raw_material_categories?.name || resolvedCat.name,
        unit: dupCheck.unit,
        currentStock: 0,
        minStockThreshold: Number(dupCheck.min_stock_threshold || 50),
        costPerUnit: Number(dupCheck.cost_per_unit || 0),
        supplier: data.supplier || 'Local Supplier',
        status: 'out_of_stock',
        lastRestockedDate: new Date().toISOString().split('T')[0],
      };
    }

    const prefix = cleanName.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || 'MAT';
    const materialCode = `RM-${prefix}-${Math.floor(100 + Math.random() * 900)}-${Date.now().toString().slice(-3)}`;

    const { data: created, error } = await supabase
      .from('raw_materials')
      .insert({
        organization_id: orgId,
        category_id: resolvedCat.id,
        material_code: materialCode,
        name: cleanName,
        unit: data.unit || 'Litres',
        cost_per_unit: Number(data.costPerUnit || 0),
        min_stock_threshold: data.minStockThreshold !== undefined ? Number(data.minStockThreshold) : 50,
        is_active: true,
      })
      .select('id, name, name_mr, unit, min_stock_threshold, cost_per_unit, raw_material_categories(name)')
      .single();

    if (error) throw error;
    return {
      id: created.id,
      name: created.name,
      nameMr: created.name_mr,
      category: (created as any).raw_material_categories?.name || resolvedCat.name,
      unit: created.unit,
      currentStock: 0,
      minStockThreshold: Number(created.min_stock_threshold || 0),
      costPerUnit: Number(created.cost_per_unit || 0),
      supplier: data.supplier || 'Local Supplier',
      status: 'out_of_stock',
      lastRestockedDate: new Date().toISOString().split('T')[0],
    };
  },

  async fetchRawMaterialMovements(): Promise<RawMaterialMovement[]> {
    const { data: txs, error } = await supabase
      .from('raw_material_transactions')
      .select(`
        id,
        material_id:raw_material_id,
        transaction_type,
        quantity,
        reference_type,
        notes,
        created_at,
        raw_materials(name, unit)
      `)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) throw error;

    return (txs || []).map((t: any): RawMaterialMovement => {
      const d = new Date(t.created_at);
      return {
        id: t.id,
        date: d.toISOString().split('T')[0],
        time: d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        materialId: t.material_id,
        materialName: (t as any).raw_materials?.name || 'Raw Material',
        type: (t.transaction_type || 'purchase') as RawMaterialMovementType,
        quantity: Number(t.quantity),
        unit: (t as any).raw_materials?.unit || 'Litres',
        reference: t.reference_type || 'PO-DIRECT',
        user: 'Procurement Officer',
        notes: t.notes || undefined,
      };
    });
  },

  async addRawMaterialStock(materialId: string, qty: number, reference: string, notes?: string) {
    const orgId = await getEffectiveOrgId();
    const { data: loc } = await supabase
      .from('locations')
      .select('id')
      .eq('organization_id', orgId)
      .limit(1)
      .maybeSingle();

    const locId = loc?.id;
    if (!locId) throw new Error('No storage location found for organization');

    const { error } = await supabase.from('raw_material_transactions').insert({
      organization_id: orgId,
      location_id: locId,
      raw_material_id: materialId,
      transaction_type: 'purchase',
      quantity: qty,
      reference_type: reference,
      notes: notes || 'Raw material inward restock',
    });

    if (error) throw error;
  },

  async recordRawMaterialUsage(materialId: string, qty: number, reference?: string, notes?: string): Promise<boolean> {
    const orgId = await getEffectiveOrgId();
    const { data: loc } = await supabase
      .from('locations')
      .select('id')
      .eq('organization_id', orgId)
      .limit(1)
      .maybeSingle();

    const locId = loc?.id;
    if (!locId) throw new Error('No storage location found for organization');

    const { error } = await supabase.from('raw_material_transactions').insert({
      organization_id: orgId,
      location_id: locId,
      raw_material_id: materialId,
      transaction_type: 'production_consumption',
      quantity: -Math.abs(qty),
      reference_type: reference || 'production_run',
      notes: notes || 'Consumed in batch processing',
    });

    if (error) throw error;
    return true;
  },

  async updateMinSafetyStock(materialId: string, minStockThreshold: number): Promise<void> {
    if (minStockThreshold < 0 || Number.isNaN(minStockThreshold)) {
      throw new Error('Minimum safety stock limit cannot be negative');
    }
    const { error } = await supabase
      .from('raw_materials')
      .update({
        min_stock_threshold: minStockThreshold,
        updated_at: new Date().toISOString(),
      })
      .eq('id', materialId);

    if (error) throw error;
  },

  async updateRawMaterial(materialId: string, data: {
    name: string;
    category?: string;
    unit: string;
    minStockThreshold: number;
    costPerUnit?: number;
    nameMr?: string;
  }): Promise<void> {
    const cleanName = data.name.trim();
    if (!cleanName) throw new Error('Raw material name is required');
    if (data.minStockThreshold < 0 || Number.isNaN(data.minStockThreshold)) {
      throw new Error('Minimum safety stock limit cannot be negative');
    }

    const orgId = await getEffectiveOrgId();
    const updatePayload: Record<string, any> = {
      name: cleanName,
      unit: data.unit.trim() || 'Litres',
      min_stock_threshold: Number(data.minStockThreshold),
      updated_at: new Date().toISOString(),
    };

    if (data.category !== undefined && data.category.trim()) {
      const resolvedCat = await this.resolveCategoryId(orgId, data.category);
      updatePayload.category_id = resolvedCat.id;
    }
    if (data.costPerUnit !== undefined) {
      updatePayload.cost_per_unit = Math.max(0, Number(data.costPerUnit));
    }
    if (data.nameMr !== undefined) {
      updatePayload.name_mr = data.nameMr.trim() || null;
    }

    const { error } = await supabase
      .from('raw_materials')
      .update(updatePayload)
      .eq('id', materialId);

    if (error) throw error;
  },
};
