import { supabase } from '../lib/supabase';
import { Order, OrderItem, OrderStatus } from '../types/dairy';
import { getEffectiveOrgId } from './orgService';

export const orderService = {
  async fetchOrders(): Promise<Order[]> {
    const { data: ordersData, error: oErr } = await supabase
      .from('orders')
      .select(`
        id,
        order_number,
        order_type,
        customer_id,
        direct_customer_id,
        direct_customer_name,
        direct_customer_mobile,
        direct_customer_address,
        delivery_address,
        delivery_instructions,
        delivery_contact_person,
        delivery_contact_number,
        event_name,
        event_type,
        order_date,
        requested_delivery_date,
        status,
        subtotal,
        discount_amount,
        tax_amount,
        total_amount,
        payment_status,
        notes,
        confirmed_at,
        confirmed_by,
        dispatched_at,
        dispatched_by,
        invoices(
          id,
          invoice_number
        ),
        customers(
          id,
          business_name,
          sales_channel_id,
          sales_channels(id, name, code)
        ),
        order_items(
          id,
          product_sku_id,
          batch_id,
          quantity,
          unit_price,
          line_total,
          batches(
            id,
            batch_number,
            expiry_date
          ),
          product_skus(
            id,
            sku_code,
            variant_name,
            pack_size,
            unit,
            products(id, name)
          )
        )
      `)
      .order('created_at', { ascending: false });

    if (oErr) throw oErr;

    return (ordersData || []).map((o: any): Order => {
      // Defensive deduplication: ensure each SKU appears at most once per order
      const rawOrderItems = o.order_items || [];
      const seenSkus = new Set<string>();
      const uniqueOrderItems: any[] = [];
      for (const it of rawOrderItems) {
        const skuKey = it.product_sku_id || it.id;
        if (!seenSkus.has(skuKey)) {
          seenSkus.add(skuKey);
          uniqueOrderItems.push(it);
        }
      }

      const items: OrderItem[] = uniqueOrderItems.map((it: any) => {
        const prod = it.product_skus?.products;
        const sku = it.product_skus;
        const variantLabel = sku?.variant_name || sku?.pack_size || '';
        const displayName = prod?.name ? (variantLabel ? `${prod.name} (${variantLabel})` : prod.name) : 'Dairy Product';

        return {
          id: it.id,
          productId: prod?.id || it.product_sku_id,
          skuId: sku?.id || it.product_sku_id,
          skuCode: sku?.sku_code,
          variantName: sku?.variant_name || sku?.pack_size,
          batchId: it.batch_id || it.batches?.id || undefined,
          batchNumber: it.batches?.batch_number || undefined,
          expiryDate: it.batches?.expiry_date || undefined,
          productName: displayName,
          unit: sku?.pack_size || sku?.unit || 'pack',
          quantity: Number(it.quantity),
          unitPrice: Number(it.unit_price),
          totalPrice: Number(it.line_total),
        };
      });

      const inv = Array.isArray(o.invoices) ? o.invoices[0] : o.invoices;
      const isDirect = o.order_type === 'direct_customer' || (!o.customer_id && Boolean(o.direct_customer_id || o.direct_customer_name));
      const displayName = isDirect
        ? (o.direct_customer_name || 'Direct Customer')
        : (o.customers?.business_name || 'Retailer Customer');

      return {
        id: o.id,
        orderNumber: o.order_number.startsWith('#') ? o.order_number : `#${o.order_number}`,
        orderType: isDirect ? 'direct_customer' : 'shop',
        retailerId: o.customer_id || undefined,
        retailerName: displayName,
        retailerChannelId: o.customers?.sales_channel_id,
        retailerChannelName: o.customers?.sales_channels?.name,
        retailerChannelCode: o.customers?.sales_channels?.code,
        directCustomerId: o.direct_customer_id || undefined,
        directCustomerName: o.direct_customer_name || undefined,
        directCustomerMobile: o.direct_customer_mobile || undefined,
        directCustomerAddress: o.direct_customer_address || undefined,
        deliveryAddress: o.delivery_address || undefined,
        deliveryInstructions: o.delivery_instructions || undefined,
        deliveryContactPerson: o.delivery_contact_person || undefined,
        deliveryContactNumber: o.delivery_contact_number || undefined,
        eventName: o.event_name || undefined,
        eventType: o.event_type || undefined,
        orderDate: o.order_date,
        deliveryDate: o.requested_delivery_date || undefined,
        status: o.status as OrderStatus,
        totalAmount: Number(o.total_amount),
        paymentStatus: o.payment_status as 'paid' | 'unpaid' | 'partial',
        notes: o.notes || undefined,
        confirmedAt: o.confirmed_at || undefined,
        confirmedBy: o.confirmed_by || undefined,
        dispatchedAt: o.dispatched_at || undefined,
        dispatchedBy: o.dispatched_by || undefined,
        invoiceId: inv?.id || undefined,
        invoiceNumber: inv?.invoice_number || undefined,
        items,
      };
    });
  },

  async resolveCustomerChannelPricing(customerId: string): Promise<Record<string, { standardPrice: number; minimumPrice: number; channelName: string }>> {
    const { data: customer } = await supabase
      .from('customers')
      .select('sales_channel_id, sales_channels(name)')
      .eq('id', customerId)
      .maybeSingle();

    if (!customer?.sales_channel_id) return {};

    const channelName = (customer as any)?.sales_channels?.name || 'Channel';

    // 1. Fetch SKU channel prices
    const { data: skuPrices } = await supabase
      .from('sku_channel_prices')
      .select('sku_id, standard_price, minimum_price')
      .eq('channel_id', customer.sales_channel_id)
      .eq('is_active', true);

    // 2. Fetch legacy product channel prices for fallback
    const { data: prodPrices } = await supabase
      .from('product_channel_prices')
      .select('product_id, standard_price, minimum_price')
      .eq('channel_id', customer.sales_channel_id)
      .eq('is_active', true);

    const result: Record<string, { standardPrice: number; minimumPrice: number; channelName: string }> = {};

    if (prodPrices) {
      prodPrices.forEach((p: any) => {
        result[p.product_id] = {
          standardPrice: Number(p.standard_price),
          minimumPrice: Number(p.minimum_price),
          channelName,
        };
      });
    }

    if (skuPrices) {
      skuPrices.forEach((p: any) => {
        result[p.sku_id] = {
          standardPrice: Number(p.standard_price),
          minimumPrice: Number(p.minimum_price),
          channelName,
        };
      });
    }

    return result;
  },

  async createOrder(params: {
    customerId?: string;
    orderType?: 'shop' | 'direct_customer';
    directCustomerId?: string;
    directCustomerName?: string;
    directCustomerMobile?: string;
    directCustomerAddress?: string;
    deliveryAddress?: string;
    deliveryInstructions?: string;
    deliveryContactPerson?: string;
    deliveryContactNumber?: string;
    eventName?: string;
    eventType?: string;
    items: {
      productId?: string;
      skuId?: string;
      batchId?: string;
      productName: string;
      quantity: number;
      unitPrice: number;
    }[];
    notes?: string;
    deliveryDate?: string;
  }): Promise<Order> {
    const isDirect = params.orderType === 'direct_customer' || Boolean(params.directCustomerId || params.directCustomerName);
    const orderType = isDirect ? 'direct_customer' : 'shop';

    let channelId: string | undefined;
    let channelName = 'Channel';
    let customerData: any = null;

    if (params.customerId) {
      // 1. Fetch customer's sales channel and validate minimum prices
      const { data } = await supabase
        .from('customers')
        .select('id, sales_channel_id, sales_channels(id, name, code)')
        .eq('id', params.customerId)
        .maybeSingle();

      customerData = data;
      channelId = customerData?.sales_channel_id;
      channelName = (customerData as any)?.sales_channels?.name || 'Channel';
    }

    const itemSkuIds = params.items.map(i => i.skuId).filter(Boolean) as string[];
    const itemProdIds = params.items.map(i => i.productId).filter(Boolean) as string[];

    if (channelId) {
      // Lookup SKU channel prices
      const skuChannelPrices = itemSkuIds.length > 0
        ? (await supabase
            .from('sku_channel_prices')
            .select('sku_id, standard_price, minimum_price, is_active')
            .eq('channel_id', channelId)
            .eq('is_active', true)
            .in('sku_id', itemSkuIds)).data
        : null;

      // Lookup product channel prices fallback
      const prodChannelPrices = itemProdIds.length > 0
        ? (await supabase
            .from('product_channel_prices')
            .select('product_id, standard_price, minimum_price, is_active')
            .eq('channel_id', channelId)
            .eq('is_active', true)
            .in('product_id', itemProdIds)).data
        : null;

      const priceMap: Record<string, { standard: number; minimum: number }> = {};
      if (prodChannelPrices) {
        prodChannelPrices.forEach((cp: any) => {
          priceMap[cp.product_id] = {
            standard: Number(cp.standard_price),
            minimum: Number(cp.minimum_price),
          };
        });
      }
      if (skuChannelPrices) {
        skuChannelPrices.forEach((cp: any) => {
          priceMap[cp.sku_id] = {
            standard: Number(cp.standard_price),
            minimum: Number(cp.minimum_price),
          };
        });
      }

      // Validate each item against the channel minimum price rule & enforce authoritative channel pricing
      for (const item of params.items) {
        const rule = (item.skuId ? priceMap[item.skuId] : undefined) || (item.productId ? priceMap[item.productId] : undefined);
        if (rule) {
          if (item.unitPrice < rule.minimum) {
            throw new Error(
              `Selling price ₹${item.unitPrice} cannot be lower than the minimum allowed price of ₹${rule.minimum} for the ${channelName} channel on "${item.productName}".`
            );
          }
          // Section 24: Authoritative price validation - do not trust manipulated browser prices lower than standard price for customer portal
          if (params.notes?.includes('Customer') || (params as any).isCustomerOrder) {
            item.unitPrice = rule.standard;
          }
        }
      }
    }

    const orgId = await getEffectiveOrgId();

    // Generate atomic sequence number
    let orderNum = `MD-${Math.floor(1000 + Math.random() * 9000)}`;
    try {
      const { data: seqNum, error: rpcErr } = await supabase.rpc('next_document_number', {
        p_org_id: orgId,
        p_doc_type: 'order',
        p_prefix: 'MD-ORD',
        p_padding: 4
      });
      if (!rpcErr && seqNum) {
        orderNum = seqNum;
      }
    } catch {
      // Fallback
    }

    const totalAmount = params.items.reduce((sum, item) => sum + (item.quantity * item.unitPrice), 0);

    // 2. Insert order header
    const { data: newOrder, error: oErr } = await supabase
      .from('orders')
      .insert({
        organization_id: orgId,
        customer_id: params.customerId || null,
        order_type: orderType,
        direct_customer_id: params.directCustomerId || null,
        direct_customer_name: params.directCustomerName || null,
        direct_customer_mobile: params.directCustomerMobile || null,
        direct_customer_address: params.directCustomerAddress || null,
        delivery_address: params.deliveryAddress || null,
        delivery_instructions: params.deliveryInstructions || null,
        delivery_contact_person: params.deliveryContactPerson || null,
        delivery_contact_number: params.deliveryContactNumber || null,
        event_name: params.eventName || null,
        event_type: params.eventType || null,
        order_number: orderNum,
        order_date: new Date().toISOString().split('T')[0],
        requested_delivery_date: params.deliveryDate || null,
        status: 'pending',
        subtotal: totalAmount,
        discount_amount: 0,
        tax_amount: 0,
        total_amount: totalAmount,
        payment_status: 'unpaid',
        notes: params.notes || null,
      })
      .select('*, customers(business_name)')
      .single();

    if (oErr) throw oErr;

    // 3. Resolve SKU ID for each item
    // If item.skuId already provided, use directly; otherwise lookup default SKU for product_id
    const needsSkuLookup = params.items.filter(i => !i.skuId && i.productId).map(i => i.productId as string);
    const skuMap: Record<string, any> = {};

    if (needsSkuLookup.length > 0) {
      const { data: lookedUpSkus } = await supabase
        .from('product_skus')
        .select('id, product_id, pack_size, unit, selling_price')
        .in('product_id', needsSkuLookup);

      if (lookedUpSkus) {
        lookedUpSkus.forEach((s: any) => {
          if (!skuMap[s.product_id]) skuMap[s.product_id] = s;
        });
      }
    }

    // 4. Insert order line items (snapshots the unit_price permanently)
    const orderItemsRows = params.items.map(i => {
      let finalSkuId = i.skuId;
      if (!finalSkuId && i.productId) {
        finalSkuId = skuMap[i.productId]?.id;
      }
      if (!finalSkuId) {
        throw new Error(`Cannot place order: Product ${i.productId || 'selected'} has no active SKU configured.`);
      }

      return {
        order_id: newOrder.id,
        product_sku_id: finalSkuId,
        batch_id: i.batchId || null,
        quantity: i.quantity,
        unit_price: i.unitPrice,
        discount_amount: 0,
        tax_percent: 0,
        tax_amount: 0,
        line_total: i.quantity * i.unitPrice,
      };
    });

    const { error: itemsErr } = await supabase
      .from('order_items')
      .insert(orderItemsRows);

    if (itemsErr) {
      // Clean up order if item insertion failed (e.g. database trigger error)
      await supabase.from('orders').delete().eq('id', newOrder.id);
      throw new Error(`Order failed: ${itemsErr.message}`);
    }

    // 5. Record status history
    await supabase.from('order_status_history').insert({
      order_id: newOrder.id,
      from_status: null,
      to_status: 'pending',
      notes: 'Order created with snapshotted channel pricing'
    });

    // Update customer last_order_at if shop customer
    if (params.customerId) {
      await supabase.from('customers').update({
        last_order_at: new Date().toISOString()
      }).eq('id', params.customerId);
    }

    return {
      id: newOrder.id,
      orderNumber: `#${orderNum}`,
      orderType,
      retailerId: params.customerId || undefined,
      retailerName: isDirect ? (params.directCustomerName || 'Direct Customer') : (newOrder.customers?.business_name || 'Retailer'),
      retailerChannelId: channelId,
      retailerChannelName: channelName,
      retailerChannelCode: (customerData as any)?.sales_channels?.code,
      directCustomerId: params.directCustomerId || undefined,
      directCustomerName: params.directCustomerName || undefined,
      directCustomerMobile: params.directCustomerMobile || undefined,
      directCustomerAddress: params.directCustomerAddress || undefined,
      deliveryAddress: params.deliveryAddress || undefined,
      deliveryInstructions: params.deliveryInstructions || undefined,
      deliveryContactPerson: params.deliveryContactPerson || undefined,
      deliveryContactNumber: params.deliveryContactNumber || undefined,
      eventName: params.eventName || undefined,
      eventType: params.eventType || undefined,
      orderDate: newOrder.order_date,
      deliveryDate: params.deliveryDate,
      status: 'pending',
      totalAmount,
      paymentStatus: 'unpaid',
      notes: params.notes,
      items: params.items.map(i => ({
        productId: i.productId || i.skuId || '',
        skuId: i.skuId,
        productName: i.productName,
        unit: (i.productId ? skuMap[i.productId]?.pack_size : undefined) || 'pack',
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        totalPrice: i.quantity * i.unitPrice
      }))
    };
  },

  async updateOrder(orderId: string, params: {
    customerId?: string;
    items: {
      productId?: string;
      skuId?: string;
      batchId?: string;
      productName?: string;
      quantity: number;
      unitPrice: number;
    }[];
    notes?: string;
    deliveryDate?: string;
    status?: OrderStatus;
  }): Promise<Order> {
    if (!params.items || params.items.length === 0) {
      throw new Error('Order must contain at least one item');
    }

    // 1. Fetch current order details
    const { data: currentOrder, error: curErr } = await supabase
      .from('orders')
      .select('id, customer_id, order_number, order_date, status, notes, requested_delivery_date, payment_status, customers(id, business_name, sales_channel_id, sales_channels(name, code))')
      .eq('id', orderId)
      .single();

    if (curErr) throw curErr;

    const targetCustomerId = params.customerId || currentOrder.customer_id;

    // 2. Fetch customer's sales channel and validate minimum prices
    const { data: customerData } = await supabase
      .from('customers')
      .select('id, business_name, sales_channel_id, sales_channels(id, name, code)')
      .eq('id', targetCustomerId)
      .maybeSingle();

    const channelId = customerData?.sales_channel_id;
    const channelName = (customerData as any)?.sales_channels?.name || 'Channel';

    const itemSkuIds = params.items.map(i => i.skuId).filter(Boolean) as string[];
    const itemProdIds = params.items.map(i => i.productId).filter(Boolean) as string[];

    if (channelId) {
      // Lookup SKU channel prices
      const skuChannelPrices = itemSkuIds.length > 0
        ? (await supabase
            .from('sku_channel_prices')
            .select('sku_id, standard_price, minimum_price, is_active')
            .eq('channel_id', channelId)
            .eq('is_active', true)
            .in('sku_id', itemSkuIds)).data
        : null;

      // Lookup product channel prices fallback
      const prodChannelPrices = itemProdIds.length > 0
        ? (await supabase
            .from('product_channel_prices')
            .select('product_id, standard_price, minimum_price, is_active')
            .eq('channel_id', channelId)
            .eq('is_active', true)
            .in('product_id', itemProdIds)).data
        : null;

      const priceMap: Record<string, { standard: number; minimum: number }> = {};
      if (prodChannelPrices) {
        prodChannelPrices.forEach((cp: any) => {
          priceMap[cp.product_id] = {
            standard: Number(cp.standard_price),
            minimum: Number(cp.minimum_price),
          };
        });
      }
      if (skuChannelPrices) {
        skuChannelPrices.forEach((cp: any) => {
          priceMap[cp.sku_id] = {
            standard: Number(cp.standard_price),
            minimum: Number(cp.minimum_price),
          };
        });
      }

      // Enforce floor prices strictly
      for (const item of params.items) {
        const rule = (item.skuId ? priceMap[item.skuId] : undefined) || (item.productId ? priceMap[item.productId] : undefined);
        if (rule && item.unitPrice < rule.minimum) {
          throw new Error(
            `Selling price ₹${item.unitPrice} cannot be lower than the minimum allowed price of ₹${rule.minimum} for the ${channelName} channel on "${item.productName || 'selected product'}".`
          );
        }
      }
    }

    // 3. Resolve SKUs for each product
    const needsSkuLookup = params.items.filter(i => !i.skuId && i.productId).map(i => i.productId as string);
    const skuMap: Record<string, any> = {};

    if (needsSkuLookup.length > 0) {
      const { data: allSkus } = await supabase
        .from('product_skus')
        .select('id, product_id, pack_size, unit, selling_price')
        .in('product_id', needsSkuLookup);

      if (allSkus) {
        allSkus.forEach((s: any) => {
          if (!skuMap[s.product_id]) skuMap[s.product_id] = s;
        });
      }
    }

    const totalAmount = params.items.reduce((sum, item) => sum + (item.quantity * item.unitPrice), 0);

    // 4. Update order header
    const updatePayload: Record<string, any> = {
      subtotal: totalAmount,
      total_amount: totalAmount,
    };
    if (params.customerId) updatePayload.customer_id = params.customerId;
    if (params.notes !== undefined) updatePayload.notes = params.notes;
    if (params.deliveryDate !== undefined) updatePayload.requested_delivery_date = params.deliveryDate || null;
    if (params.status) updatePayload.status = params.status;

    const { error: updErr } = await supabase
      .from('orders')
      .update(updatePayload)
      .eq('id', orderId);

    if (updErr) throw updErr;

    // 5. Check if order items actually changed before attempting modification
    const { data: existingItems } = await supabase
      .from('order_items')
      .select('id, product_sku_id, quantity, unit_price')
      .eq('order_id', orderId);

    const resolvedItems = params.items.map(i => {
      let finalSkuId = i.skuId;
      if (!finalSkuId && i.productId) {
        finalSkuId = skuMap[i.productId]?.id;
      }
      if (!finalSkuId) {
        throw new Error(`Cannot update order: Product ${i.productId || 'selected'} has no active SKU configured.`);
      }
      return {
        ...i,
        skuId: finalSkuId,
      };
    });

    // Check if resolvedItems match existingItems identically (same count, same skus, same quantities, same prices)
    const itemsAreIdentical = Boolean(
      existingItems &&
      existingItems.length === resolvedItems.length &&
      resolvedItems.every(ri =>
        existingItems.some(
          ei =>
            ei.product_sku_id === ri.skuId &&
            Number(ei.quantity) === Number(ri.quantity) &&
            Number(ei.unit_price) === Number(ri.unitPrice)
        )
      )
    );

    if (!itemsAreIdentical) {
      // Items have changed. Try delete old items first.
      const { error: delErr } = await supabase
        .from('order_items')
        .delete()
        .eq('order_id', orderId);

      if (delErr) {
        console.warn('Could not delete old order items (check RLS):', delErr);
      }

      // Check what items remain to avoid duplicates
      const { data: remainingItems } = await supabase
        .from('order_items')
        .select('id, product_sku_id')
        .eq('order_id', orderId);

      const remainingSkuSet = new Set((remainingItems || []).map(r => r.product_sku_id));

      // Filter out any row whose SKU already exists in order_items to prevent duplicating rows
      const newItemsToInsert = resolvedItems.filter(ri => !remainingSkuSet.has(ri.skuId));

      if (newItemsToInsert.length > 0) {
        const orderItemsRows = newItemsToInsert.map(i => ({
          order_id: orderId,
          product_sku_id: i.skuId,
          batch_id: i.batchId || null,
          quantity: i.quantity,
          unit_price: i.unitPrice,
          discount_amount: 0,
          tax_percent: 0,
          tax_amount: 0,
          line_total: i.quantity * i.unitPrice,
        }));

        const { error: itemsErr } = await supabase
          .from('order_items')
          .insert(orderItemsRows);

        if (itemsErr) throw itemsErr;
      }
    }

    // 6. Record status history
    await supabase.from('order_status_history').insert({
      order_id: orderId,
      from_status: currentOrder.status,
      to_status: params.status || currentOrder.status,
      notes: 'Order items and pricing modified by staff'
    });

    return {
      id: orderId,
      orderNumber: currentOrder.order_number.startsWith('#') ? currentOrder.order_number : `#${currentOrder.order_number}`,
      retailerId: targetCustomerId,
      retailerName: customerData?.business_name || (currentOrder as any).customers?.business_name || 'Retailer',
      retailerChannelId: channelId,
      retailerChannelName: channelName,
      retailerChannelCode: (customerData as any)?.sales_channels?.code,
      orderDate: currentOrder.order_date,
      deliveryDate: params.deliveryDate !== undefined ? params.deliveryDate : currentOrder.requested_delivery_date,
      status: (params.status || currentOrder.status) as OrderStatus,
      totalAmount,
      paymentStatus: (currentOrder as any).payment_status || 'unpaid',
      notes: params.notes !== undefined ? params.notes : currentOrder.notes,
      items: params.items.map(i => ({
        productId: i.productId || i.skuId || '',
        skuId: i.skuId,
        productName: i.productName || 'Dairy Product',
        unit: (i.productId ? skuMap[i.productId]?.pack_size : undefined) || 'pack',
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        totalPrice: i.quantity * i.unitPrice,
      }))
    };
  },

  async confirmOrder(orderId: string, userId?: string, itemBatches?: Record<string, string>) {
    // 1. Fetch line items for this order to perform strict verification
    const { data: orderItems, error: oiErr } = await supabase
      .from('order_items')
      .select(`
        id,
        order_id,
        product_sku_id,
        quantity,
        batch_id,
        product_skus(
          id,
          product_id,
          pack_size,
          unit,
          products(id, name)
        )
      `)
      .eq('order_id', orderId);

    if (oiErr) throw oiErr;
    if (!orderItems || orderItems.length === 0) {
      throw new Error('Cannot confirm order: Order has no line items.');
    }

    // 2. Strict Rule Validation: Every item must have an existing active batch with sufficient stock
    for (const item of orderItems) {
      const prodName = (item.product_skus as any)?.products?.name || 'Dairy Product';
      let allocatedBatchId = itemBatches?.[item.id] || itemBatches?.[item.product_sku_id] || item.batch_id;

      if (!allocatedBatchId) {
        // Query active batches for this SKU or product
        const { data: activeBatches } = await supabase
          .from('batches')
          .select('id, batch_number, status, batch_stock(quantity_on_hand, quantity_reserved)')
          .eq('product_sku_id', item.product_sku_id)
          .eq('status', 'active')
          .order('production_date', { ascending: true });

        if (!activeBatches || activeBatches.length === 0) {
          throw new Error(`Cannot confirm order: No active batch exists for product "${prodName}". You must log a production batch before confirmation.`);
        }

        // Find earliest FIFO batch with sufficient stock
        const validBatch = activeBatches.find((b: any) => {
          const stock = b.batch_stock?.[0];
          const available = Math.max(0, Number(stock?.quantity_on_hand || 0) - Number(stock?.quantity_reserved || 0));
          return available >= Number(item.quantity);
        });

        if (!validBatch) {
          const highestAvail = Math.max(...activeBatches.map((b: any) => {
            const stock = b.batch_stock?.[0];
            return Math.max(0, Number(stock?.quantity_on_hand || 0) - Number(stock?.quantity_reserved || 0));
          }));
          throw new Error(`Cannot confirm order: Insufficient stock for product "${prodName}". Ordered: ${item.quantity}, Max available in batch: ${highestAvail}.`);
        }

        allocatedBatchId = validBatch.id;
      } else {
        // Verify specifically chosen batch
        const { data: batchRow } = await supabase
          .from('batches')
          .select('id, batch_number, status, batch_stock(quantity_on_hand, quantity_reserved)')
          .eq('id', allocatedBatchId)
          .maybeSingle();

        if (!batchRow) {
          throw new Error(`Cannot confirm order: Selected batch for "${prodName}" does not exist in inventory.`);
        }

        if (batchRow.status !== 'active') {
          throw new Error(`Cannot confirm order: Batch #${batchRow.batch_number} for "${prodName}" is currently ${batchRow.status}. Only active batches can be confirmed.`);
        }

        const stock = (batchRow as any).batch_stock?.[0];
        const available = Math.max(0, Number(stock?.quantity_on_hand || 0) - Number(stock?.quantity_reserved || 0));
        if (available < Number(item.quantity)) {
          throw new Error(`Cannot confirm order: Insufficient stock in Batch #${batchRow.batch_number} for "${prodName}". Ordered: ${item.quantity}, Available: ${available}.`);
        }
      }

      // Assign the verified batch to the order item
      await supabase
        .from('order_items')
        .update({ batch_id: allocatedBatchId })
        .eq('id', item.id);
    }

    // 3. Confirm order in database
    const { data, error } = await supabase.rpc('bulk_confirm_orders', {
      p_order_ids: [orderId],
      p_user_id: userId || null,
    });
    if (error) throw error;
    return data;
  },

  async generateInvoiceForOrder(orderId: string, userId?: string) {
    const { data, error } = await supabase.rpc('generate_invoice_for_order', {
      p_order_id: orderId,
      p_user_id: userId || null,
    });
    if (error) throw error;
    return data;
  },

  async bulkGenerateInvoices(orderIds: string[], userId?: string) {
    const { data, error } = await supabase.rpc('bulk_generate_invoices', {
      p_order_ids: orderIds,
      p_user_id: userId || null,
    });
    if (error) throw error;
    return data;
  },

  async dispatchOrder(orderId: string, userId?: string) {
    const { data, error } = await supabase.rpc('dispatch_order_and_create_invoice', {
      p_order_id: orderId,
      p_user_id: userId || null,
    });
    if (error) throw error;
    return data;
  },

  async bulkConfirmOrders(orderIds: string[], userId?: string) {
    const confirmedIds: string[] = [];
    const skippedDetails: { orderId: string; reason: string }[] = [];

    for (const orderId of orderIds) {
      try {
        await this.confirmOrder(orderId, userId);
        confirmedIds.push(orderId);
      } catch (err: any) {
        skippedDetails.push({
          orderId,
          reason: err.message || 'Validation failed',
        });
      }
    }

    return {
      success: true,
      confirmed_count: confirmedIds.length,
      skipped_count: skippedDetails.length,
      skipped_details: skippedDetails,
    };
  },

  async bulkDispatchOrders(orderIds: string[], userId?: string) {
    const { data, error } = await supabase.rpc('bulk_dispatch_orders', {
      p_order_ids: orderIds,
      p_user_id: userId || null,
    });
    if (error) throw error;
    return data;
  },

  async updateOrderStatus(orderId: string, status: OrderStatus, userId?: string) {
    if (status === 'confirmed') {
      return await this.confirmOrder(orderId, userId);
    }
    if (status === 'dispatched') {
      return await this.dispatchOrder(orderId, userId);
    }
    if (status === 'delivered') {
      const { data: inv } = await supabase
        .from('invoices')
        .select('id')
        .eq('order_id', orderId)
        .maybeSingle();

      if (inv?.id) {
        return await supabase.rpc('mark_invoice_delivered', {
          p_invoice_id: inv.id,
          p_user_id: userId || null,
        });
      }

      const { error } = await supabase
        .from('orders')
        .update({
          status: 'delivered',
          delivered_at: new Date().toISOString(),
          delivered_by: userId || null,
        })
        .eq('id', orderId);

      if (error) throw error;
      return;
    }

    const { error } = await supabase
      .from('orders')
      .update({ status })
      .eq('id', orderId);

    if (error) throw error;

    await supabase.from('order_status_history').insert({
      order_id: orderId,
      to_status: status,
      notes: `Status changed to ${status}`
    });
  },

  async deleteOrder(orderId: string): Promise<void> {
    const { error } = await supabase.rpc('delete_sales_order', {
      p_order_id: orderId,
    });
    if (error) {
      throw new Error(error.message || 'Failed to delete order');
    }
  }
};
