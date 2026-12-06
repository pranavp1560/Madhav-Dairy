import { supabase } from '../lib/supabase';
import { Retailer } from '../types/dairy';
import { getEffectiveOrgId } from './orgService';

export const customerService = {
  async fetchCustomers(): Promise<Retailer[]> {
    const { data: custs, error: custErr } = await supabase
      .from('customers')
      .select(`
        *,
        sales_channels(id, name, code)
      `)
      .order('business_name');

    if (custErr) throw custErr;

    // Fetch live outstanding balances from view_customer_outstanding
    const { data: outstandings } = await supabase
      .from('view_customer_outstanding')
      .select('customer_id, outstanding_amount');

    const balanceMap: Record<string, number> = {};
    if (outstandings) {
      outstandings.forEach((o: any) => {
        balanceMap[o.customer_id] = Number(o.outstanding_amount || 0);
      });
    }

    return (custs || []).map((c: any): Retailer => ({
      id: c.id,
      businessName: c.business_name,
      ownerName: c.owner_name,
      mobile: c.mobile,
      email: c.email || '',
      address: c.address,
      area: c.area || '',
      gstin: c.gstin || '',
      creditLimit: Number(c.credit_limit || 0),
      outstandingAmount: balanceMap[c.id] !== undefined ? Math.max(0, balanceMap[c.id]) : 0,
      paymentTerms: `Net ${c.payment_terms_days || 15} Days`,
      status: c.status === 'active' ? 'active' : 'inactive',
      lastOrderDate: c.last_order_at ? c.last_order_at.split('T')[0] : '',
      salesChannelId: c.sales_channel_id || undefined,
      salesChannelName: c.sales_channels?.name || 'Retail',
      salesChannelCode: c.sales_channels?.code || 'RETAIL',
      customerCode: c.customer_code || '',
    }));
  },

  async registerCustomer(data: {
    businessName: string;
    ownerName: string;
    mobile: string;
    address: string;
    area?: string;
    email?: string;
    gstin?: string;
    creditLimit?: number;
    salesChannelId?: string;
  }): Promise<Retailer> {
    // Determine sales channel ID
    let channelId = data.salesChannelId;
    if (!channelId) {
      const { data: defaultCh } = await supabase
        .from('sales_channels')
        .select('id')
        .eq('code', 'WHOLESALE')
        .maybeSingle();

      if (defaultCh?.id) {
        channelId = defaultCh.id;
      } else {
        const { data: anyCh } = await supabase
          .from('sales_channels')
          .select('id')
          .eq('is_active', true)
          .limit(1)
          .maybeSingle();
        channelId = anyCh?.id;
      }
    }

    const orgId = await getEffectiveOrgId();

    // Generate sequential customer code via document sequences or count
    let customerCode = 'RET-1001';
    try {
      const { data: seqData, error: seqErr } = await supabase.rpc('next_document_number', {
        p_org_id: orgId,
        p_doc_type: 'customer',
        p_prefix: 'RET',
        p_padding: 4,
      });
      if (!seqErr && seqData) {
        customerCode = seqData;
      } else {
        const { count } = await supabase.from('customers').select('*', { count: 'exact', head: true });
        customerCode = `RET-${1000 + (count || 0) + 1}`;
      }
    } catch {
      const { count } = await supabase.from('customers').select('*', { count: 'exact', head: true });
      customerCode = `RET-${1000 + (count || 0) + 1}`;
    }

    const { data: newCust, error } = await supabase
      .from('customers')
      .insert({
        organization_id: orgId,
        customer_code: customerCode,
        business_name: data.businessName.trim(),
        owner_name: data.ownerName.trim(),
        mobile: data.mobile.trim(),
        email: data.email?.trim().toLowerCase() || null,
        address: data.address.trim(),
        area: data.area?.trim() || 'Pune Region',
        gstin: data.gstin?.trim() || null,
        credit_limit: data.creditLimit || 50000,
        payment_terms_days: 15,
        status: 'active',
        sales_channel_id: channelId,
      })
      .select('*, sales_channels(id, name, code)')
      .single();

    if (error) throw error;

    return {
      id: newCust.id,
      businessName: newCust.business_name,
      ownerName: newCust.owner_name,
      mobile: newCust.mobile,
      email: newCust.email || '',
      address: newCust.address,
      area: newCust.area || '',
      gstin: newCust.gstin || '',
      creditLimit: Number(newCust.credit_limit || 0),
      outstandingAmount: 0,
      paymentTerms: `Net ${newCust.payment_terms_days || 15} Days`,
      status: 'active',
      lastOrderDate: '',
      salesChannelId: newCust.sales_channel_id,
      salesChannelName: (newCust as any).sales_channels?.name || 'Wholesale',
      salesChannelCode: (newCust as any).sales_channels?.code || 'WHOLESALE',
    };
  },

  async updateCustomer(customerId: string, data: {
    businessName: string;
    ownerName: string;
    mobile: string;
    email?: string;
    address: string;
    area?: string;
    gstin?: string;
    creditLimit?: number;
    salesChannelId?: string;
    status?: 'active' | 'inactive';
  }): Promise<void> {
    const updatePayload: Record<string, any> = {
      business_name: data.businessName.trim(),
      owner_name: data.ownerName.trim(),
      mobile: data.mobile.trim(),
      email: data.email?.trim().toLowerCase() || null,
      address: data.address.trim() || 'Address not specified',
      area: data.area?.trim() || 'Pune Region',
      gstin: data.gstin?.trim().toUpperCase() || null,
      credit_limit: data.creditLimit !== undefined ? Number(data.creditLimit) : 50000,
      updated_at: new Date().toISOString(),
    };
    if (data.salesChannelId) {
      updatePayload.sales_channel_id = data.salesChannelId;
    }
    if (data.status) {
      updatePayload.status = data.status;
    }

    const { error } = await supabase
      .from('customers')
      .update(updatePayload)
      .eq('id', customerId);

    if (error) throw error;
  },

  async updateCustomerChannel(customerId: string, channelId: string): Promise<void> {
    const { error } = await supabase
      .from('customers')
      .update({ sales_channel_id: channelId })
      .eq('id', customerId);

    if (error) throw error;
  },

  async deleteCustomer(customerId: string, cascadeTransactions = false): Promise<void> {
    const { data, error } = await supabase.rpc('admin_delete_customer', {
      p_customer_id: customerId,
      p_cascade_transactions: cascadeTransactions,
    });

    if (error) {
      // Fallback: direct delete if permitted by RLS
      const { error: directErr } = await supabase
        .from('customers')
        .delete()
        .eq('id', customerId);

      if (directErr) {
        throw new Error(error.message || directErr.message || 'Failed to delete customer.');
      }
    }
  }
};
