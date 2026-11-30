-- =============================================================================
-- Migration 041: Product Catalogue Reset & Initial Product Setup
-- Module: Product Catalog, SKUs, and Multi-Channel Pricing System
-- =============================================================================

-- Ensure column product_code exists on products
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS product_code text;
CREATE UNIQUE INDEX IF NOT EXISTS idx_products_product_code ON public.products(product_code);

CREATE OR REPLACE FUNCTION public.perform_madhav_catalogue_reset()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $body$
DECLARE
  v_old_products_deleted int;
  v_old_skus_deleted int;
  v_orders_deleted int;
  v_invoices_deleted int;
  v_payments_deleted int;
  v_dependent_cleaned int := 0;
  v_cnt int;
  
  c_org_id constant uuid := '00000000-0000-0000-0000-000000000001';
  c_retail_ch constant uuid := 'c1000000-0000-0000-0000-000000000001';
  c_wholesale_ch constant uuid := 'c1000000-0000-0000-0000-000000000002';
  c_customer_ch constant uuid := 'c1000000-0000-0000-0000-000000000003';
  
  v_cats jsonb := '[{"id":"30000000-0000-0000-0000-000000000001","name":"Basundi","nameMr":"बासुंदी","nameHi":"बासुंदी","description":"Traditional slow-cooked sweetened condensed milk desserts with rich nuts, spices and dry fruits"},{"id":"30000000-0000-0000-0000-000000000002","name":"Shrikhand & Fruitkhand","nameMr":"श्रीखंड आणि फ्रूटखंड","nameHi":"श्रीखंड और फ्रूटखंड","description":"Authentic strained yogurt chakka desserts and fresh seasonal fruit blends"},{"id":"30000000-0000-0000-0000-000000000003","name":"Dairy Products & Sweets","nameMr":"दुग्ध उत्पादने आणि मिठाई","nameHi":"डेयरी उत्पाद और मिठाई","description":"Fresh dairy sweets, indigenous roasted pedha, authentic khava, set curd, taak and lassi"},{"id":"30000000-0000-0000-0000-000000000004","name":"Ghee","nameMr":"तूप","nameHi":"घी","description":"Pure clarified butter prepared by traditional cream and Vedic bilona churning methods"}]';
  v_prods jsonb := '[{"num":1,"code":"SHB","name":"Shahi Basundi","categoryId":"30000000-0000-0000-0000-000000000001","basePrice":380,"shelfLife":15,"baseUnit":"kg","mr":"शाही बासुंदी","hi":"शाही बासुंदी","desc":"Rich condensed milk dessert infused with premium saffron, cardamom, and sliced almonds"},{"num":2,"code":"GKB","name":"Gulkand Basundi","categoryId":"30000000-0000-0000-0000-000000000001","basePrice":360,"shelfLife":15,"baseUnit":"kg","mr":"गुलकंद बासुंदी","hi":"गुलकंद बासुंदी","desc":"Slow-simmered basundi flavored with natural sun-cooked damask rose gulkand"},{"num":3,"code":"RBB","name":"Rabadi Basundi","categoryId":"30000000-0000-0000-0000-000000000001","basePrice":370,"shelfLife":15,"baseUnit":"kg","mr":"रबडी बासुंदी","hi":"रबड़ी बासुंदी","desc":"Traditional lacchedar thick rabadi basundi made from pure buffalo whole milk"},{"num":4,"code":"AJB","name":"Anjeer Basundi","categoryId":"30000000-0000-0000-0000-000000000001","basePrice":400,"shelfLife":15,"baseUnit":"kg","mr":"अंजीर बासुंदी","hi":"अंजीर बासुंदी","desc":"Exotic thick basundi blended with caramelized premium Turkish dried figs"},{"num":5,"code":"BSB","name":"Butterscotch Basundi","categoryId":"30000000-0000-0000-0000-000000000001","basePrice":350,"shelfLife":15,"baseUnit":"kg","mr":"बटरस्कॉच बासुंदी","hi":"बटरस्कॉच बासुंदी","desc":"Creamy basundi infused with rich butterscotch flavor and caramelized cashew praline"},{"num":6,"code":"SPB","name":"Sitaphal Basundi","categoryId":"30000000-0000-0000-0000-000000000001","basePrice":390,"shelfLife":15,"baseUnit":"kg","mr":"सीताफळ बासुंदी","hi":"सीताफल बासुंदी","desc":"Luscious seasonal basundi enriched with fresh natural custard apple pulp"},{"num":7,"code":"BPS","name":"Badam Pista Shrikhand","categoryId":"30000000-0000-0000-0000-000000000002","basePrice":340,"shelfLife":30,"baseUnit":"kg","mr":"बदाम पिस्ता श्रीखंड","hi":"बादाम पिस्ता श्रीखंड","desc":"Authentic strained yogurt dessert generously garnished with roasted almonds and pistachios"},{"num":8,"code":"AMR","name":"Amrakhand","categoryId":"30000000-0000-0000-0000-000000000002","basePrice":300,"shelfLife":30,"baseUnit":"kg","mr":"आम्रखंड","hi":"आम्रखंड","desc":"Classic Maharashtrian delicacy made with pure Alphonso mango pulp and fresh chakka"},{"num":9,"code":"FRK","name":"Fruitkhand","categoryId":"30000000-0000-0000-0000-000000000002","basePrice":320,"shelfLife":30,"baseUnit":"kg","mr":"फ्रूटखंड","hi":"फ्रूटखंड","desc":"Refreshing strained yogurt blend mixed with seasonal tropical fruit pulp and bits"},{"num":10,"code":"BSS","name":"Butterscotch Shrikhand","categoryId":"30000000-0000-0000-0000-000000000002","basePrice":310,"shelfLife":30,"baseUnit":"kg","mr":"बटरस्कॉच श्रीखंड","hi":"बटरस्कॉच श्रीखंड","desc":"Smooth creamy shrikhand flavored with sweet butterscotch essence and praline crunch"},{"num":11,"code":"KSS","name":"Keshar Shrikhand","categoryId":"30000000-0000-0000-0000-000000000002","basePrice":360,"shelfLife":30,"baseUnit":"kg","mr":"केशर श्रीखंड","hi":"केसर श्रीखंड","desc":"Royal shrikhand crafted with authentic Kashmiri saffron threads and fragrant green cardamom"},{"num":12,"code":"BSF","name":"Butterscotch Fruitkhand","categoryId":"30000000-0000-0000-0000-000000000002","basePrice":330,"shelfLife":30,"baseUnit":"kg","mr":"बटरस्कॉच फ्रूटखंड","hi":"बटरस्कॉच फ्रूटखंड","desc":"Unique fusion of crunchy butterscotch pearls and delicious mixed fruit chunks in rich chakka"},{"num":13,"code":"KNP","name":"Kandi Pedha","categoryId":"30000000-0000-0000-0000-000000000003","basePrice":440,"shelfLife":20,"baseUnit":"kg","mr":"कंदी पेढा","hi":"कंदी पेड़ा","desc":"Famous Satara specialty golden-brown slow-roasted caramelized khava pedha"},{"num":14,"code":"MLP","name":"Malai Pedha","categoryId":"30000000-0000-0000-0000-000000000003","basePrice":460,"shelfLife":15,"baseUnit":"kg","mr":"मलाई पेढा","hi":"मलाई पेड़ा","desc":"Soft and melt-in-mouth traditional white pedha prepared from fresh whole cream malai"},{"num":15,"code":"KHV","name":"Khava","categoryId":"30000000-0000-0000-0000-000000000003","basePrice":360,"shelfLife":10,"baseUnit":"kg","mr":"मावा / खवा","hi":"मावा / खोया","desc":"Pure unsweetened evaporated milk solids (Danedar mawa) for premium mithai making"},{"num":16,"code":"MKH","name":"Malai Khava","categoryId":"30000000-0000-0000-0000-000000000003","basePrice":400,"shelfLife":10,"baseUnit":"kg","mr":"मलाई खवा","hi":"मलाई खोया","desc":"Extra-rich full-cream fresh khava with superior fat content and velvet texture"},{"num":17,"code":"GJK","name":"Gulab Jamun Khava","categoryId":"30000000-0000-0000-0000-000000000003","basePrice":380,"shelfLife":10,"baseUnit":"kg","mr":"गुलाब जामून खवा","hi":"गुलाब जामुन खोया","desc":"Specially textured soft Hariyali khava formulated specifically for fluffy, spongy gulab jamuns"},{"num":18,"code":"TAK","name":"Taak","categoryId":"30000000-0000-0000-0000-000000000003","basePrice":50,"shelfLife":5,"baseUnit":"kg","mr":"ताक","hi":"छाछ","desc":"Refreshing traditional cultured dairy buttermilk made from freshly churned curd"},{"num":19,"code":"MTK","name":"Masala Taak","categoryId":"30000000-0000-0000-0000-000000000003","basePrice":60,"shelfLife":5,"baseUnit":"kg","mr":"मसाला ताक","hi":"मसाला छाछ","desc":"Chilled spiced buttermilk tempered with roasted cumin, rock salt, ginger, and curry leaves"},{"num":20,"code":"DAH","name":"Dahi","categoryId":"30000000-0000-0000-0000-000000000003","basePrice":80,"shelfLife":7,"baseUnit":"kg","mr":"दही","hi":"दही","desc":"Thick, creamy, naturally set probiotic curd crafted from pasteurized wholesome milk"},{"num":21,"code":"LAS","name":"Lassi","categoryId":"30000000-0000-0000-0000-000000000003","basePrice":130,"shelfLife":7,"baseUnit":"kg","mr":"लस्सी","hi":"लस्सी","desc":"Traditional Punjabi-style thick, velvety sweet lassi topped with aromatic malai essence"},{"num":22,"code":"CGC","name":"Cow Ghee (Cream Base)","categoryId":"30000000-0000-0000-0000-000000000004","basePrice":700,"shelfLife":180,"baseUnit":"kg","mr":"गायीचे तूप (क्रीम बेस)","hi":"गाय का घी (क्रीम बेस)","desc":"Pure golden cow clarified butter produced from fresh sweet cream with rich aroma"},{"num":23,"code":"CGB","name":"Cow Ghee (Bilona)","categoryId":"30000000-0000-0000-0000-000000000004","basePrice":1400,"shelfLife":180,"baseUnit":"kg","mr":"गायीचे बिलोना तूप","hi":"गाय का बिलोना घी","desc":"Vedic A2 indigenous cow ghee prepared via traditional hand-churned curd bilona method"},{"num":24,"code":"BFG","name":"Buffalo Ghee","categoryId":"30000000-0000-0000-0000-000000000004","basePrice":750,"shelfLife":180,"baseUnit":"kg","mr":"म्हशीचे तूप","hi":"भैंस का घी","desc":"Aromatic granular white buffalo ghee with high smoke point and authentic taste"}]';
  v_vars jsonb := '[{"name":"250 GM","packSize":"250 g","unit":"gm","qty":250,"weightCode":"250G","factor":0.27,"mrpFactor":1.1,"isDefault":false},{"name":"500 GM","packSize":"500 g","unit":"gm","qty":500,"weightCode":"500G","factor":0.52,"mrpFactor":1.08,"isDefault":true},{"name":"1 KG","packSize":"1 kg","unit":"kg","qty":1,"weightCode":"1KG","factor":1,"mrpFactor":1.08,"isDefault":false},{"name":"5 KG","packSize":"5 kg","unit":"kg","qty":5,"weightCode":"5KG","factor":4.75,"mrpFactor":1.06,"isDefault":false},{"name":"10 KG","packSize":"10 kg","unit":"kg","qty":10,"weightCode":"10KG","factor":9.2,"mrpFactor":1.05,"isDefault":false}]';
  
  c record;
  p record;
  v record;
  
  v_prod_id uuid;
  v_sku_id uuid;
  v_sku_code text;
  v_default_sku_price numeric;
  v_std_price numeric;
  v_min_price numeric;
  v_mrp numeric;
  v_p_idx int := 0;
  v_s_idx int := 0;
BEGIN
  -- 1. Snapshot old counts
  SELECT count(*) INTO v_old_products_deleted FROM public.products;
  SELECT count(*) INTO v_old_skus_deleted FROM public.product_skus;
  SELECT count(*) INTO v_orders_deleted FROM public.orders;
  SELECT count(*) INTO v_invoices_deleted FROM public.invoices;
  SELECT count(*) INTO v_payments_deleted FROM public.payments;

  -- 2. Deletions in foreign-key dependency order using dynamic execution
  DELETE FROM public.customer_payment_submissions;
  GET DIAGNOSTICS v_cnt = ROW_COUNT; v_dependent_cleaned := v_dependent_cleaned + v_cnt;

  DELETE FROM public.payment_allocations;
  GET DIAGNOSTICS v_cnt = ROW_COUNT; v_dependent_cleaned := v_dependent_cleaned + v_cnt;

  DELETE FROM public.delivery_trip_invoices;
  GET DIAGNOSTICS v_cnt = ROW_COUNT; v_dependent_cleaned := v_dependent_cleaned + v_cnt;

  DELETE FROM public.delivery_trips;
  GET DIAGNOSTICS v_cnt = ROW_COUNT; v_dependent_cleaned := v_dependent_cleaned + v_cnt;

  DELETE FROM public.ledger_entries WHERE reference_type IN ('invoices', 'payments') OR true;
  GET DIAGNOSTICS v_cnt = ROW_COUNT; v_dependent_cleaned := v_dependent_cleaned + v_cnt;

  DELETE FROM public.payments;

  DELETE FROM public.invoice_items;
  GET DIAGNOSTICS v_cnt = ROW_COUNT; v_dependent_cleaned := v_dependent_cleaned + v_cnt;

  DELETE FROM public.invoices;

  DELETE FROM public.order_items;
  GET DIAGNOSTICS v_cnt = ROW_COUNT; v_dependent_cleaned := v_dependent_cleaned + v_cnt;

  DELETE FROM public.order_status_history;
  GET DIAGNOSTICS v_cnt = ROW_COUNT; v_dependent_cleaned := v_dependent_cleaned + v_cnt;

  DELETE FROM public.orders;

  DELETE FROM public.customer_product_batches;
  GET DIAGNOSTICS v_cnt = ROW_COUNT; v_dependent_cleaned := v_dependent_cleaned + v_cnt;

  DELETE FROM public.inventory_transactions;
  GET DIAGNOSTICS v_cnt = ROW_COUNT; v_dependent_cleaned := v_dependent_cleaned + v_cnt;

  DELETE FROM public.notifications WHERE reference_type = 'batches';
  GET DIAGNOSTICS v_cnt = ROW_COUNT; v_dependent_cleaned := v_dependent_cleaned + v_cnt;

  DELETE FROM public.expiry_alerts;
  GET DIAGNOSTICS v_cnt = ROW_COUNT; v_dependent_cleaned := v_dependent_cleaned + v_cnt;

  DELETE FROM public.batch_stock;
  GET DIAGNOSTICS v_cnt = ROW_COUNT; v_dependent_cleaned := v_dependent_cleaned + v_cnt;

  DELETE FROM public.batches;
  GET DIAGNOSTICS v_cnt = ROW_COUNT; v_dependent_cleaned := v_dependent_cleaned + v_cnt;

  DELETE FROM public.sku_channel_prices;
  GET DIAGNOSTICS v_cnt = ROW_COUNT; v_dependent_cleaned := v_dependent_cleaned + v_cnt;

  DELETE FROM public.product_channel_prices;
  GET DIAGNOSTICS v_cnt = ROW_COUNT; v_dependent_cleaned := v_dependent_cleaned + v_cnt;

  DELETE FROM public.expiry_rules WHERE product_id IS NOT NULL;
  GET DIAGNOSTICS v_cnt = ROW_COUNT; v_dependent_cleaned := v_dependent_cleaned + v_cnt;

  DELETE FROM public.product_skus;
  DELETE FROM public.products;

  -- 3. Reset document sequences
  UPDATE public.document_sequences 
  SET last_number = 0, updated_at = now()
  WHERE document_type IN ('order', 'invoice', 'delivery_trip', 'payment', 'chalan');

  -- 4. Ensure product_code column exists on products
  BEGIN
    ALTER TABLE public.products ADD COLUMN IF NOT EXISTS product_code text;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_products_product_code ON public.products(product_code);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  -- 5. Setup Categories
  FOR c IN SELECT * FROM jsonb_to_recordset(v_cats) AS x(id uuid, name text, "nameMr" text, "nameHi" text, description text)
  LOOP
    INSERT INTO public.product_categories (id, organization_id, name, name_mr, name_hi, description, is_active)
    VALUES (c.id, c_org_id, c.name, c."nameMr", c."nameHi", c.description, true)
    ON CONFLICT (id) DO UPDATE SET
      name = EXCLUDED.name,
      name_mr = EXCLUDED.name_mr,
      name_hi = EXCLUDED.name_hi,
      description = EXCLUDED.description,
      is_active = true;
  END LOOP;

  UPDATE public.product_categories 
  SET is_active = false 
  WHERE id NOT IN (
    '30000000-0000-0000-0000-000000000001',
    '30000000-0000-0000-0000-000000000002',
    '30000000-0000-0000-0000-000000000003',
    '30000000-0000-0000-0000-000000000004'
  );

  -- 6. Insert Products, SKUs, and Channel Prices
  FOR p IN SELECT * FROM jsonb_to_recordset(v_prods) AS x(
    num int, code text, name text, "categoryId" uuid, "basePrice" numeric, 
    "shelfLife" int, "baseUnit" text, mr text, hi text, "desc" text
  )
  LOOP
    v_p_idx := v_p_idx + 1;
    v_prod_id := ('40000000-0000-0000-0000-' || lpad(v_p_idx::text, 12, '0'))::uuid;
    v_default_sku_price := round(p."basePrice" * 0.52);

    INSERT INTO public.products (
      id, organization_id, category_id, name, product_code, name_mr, name_hi,
      description, brand, base_unit, default_price, shelf_life_days,
      min_stock_threshold, is_available, is_active
    ) VALUES (
      v_prod_id, c_org_id, p."categoryId", p.name, p.code, p.mr, p.hi,
      p."desc", 'Madhav Dairy', p."baseUnit", v_default_sku_price, p."shelfLife",
      20, true, true
    );

    -- Product Level Channel Prices
    INSERT INTO public.product_channel_prices (organization_id, product_id, channel_id, standard_price, minimum_price, is_active) VALUES
      (c_org_id, v_prod_id, c_retail_ch, v_default_sku_price, round(v_default_sku_price * 0.90), true),
      (c_org_id, v_prod_id, c_wholesale_ch, round(v_default_sku_price * 0.90), round(v_default_sku_price * 0.85), true),
      (c_org_id, v_prod_id, c_customer_ch, v_default_sku_price, round(v_default_sku_price * 0.95), true);

    -- Child SKUs
    FOR v IN SELECT * FROM jsonb_to_recordset(v_vars) AS y(
      name text, "packSize" text, unit text, qty numeric, "weightCode" text, 
      factor numeric, "mrpFactor" numeric, "isDefault" boolean
    )
    LOOP
      v_s_idx := v_s_idx + 1;
      v_sku_id := ('41000000-0000-0000-0000-' || lpad(v_s_idx::text, 12, '0'))::uuid;
      v_sku_code := p.code || '-' || v."weightCode";
      v_std_price := round(p."basePrice" * v.factor);
      v_min_price := round(v_std_price * 0.90);
      v_mrp := round(v_std_price * v."mrpFactor");

      INSERT INTO public.product_skus (
        id, product_id, sku_code, variant_name, pack_size, unit, quantity,
        mrp, selling_price, is_default, is_active
      ) VALUES (
        v_sku_id, v_prod_id, v_sku_code, v.name, v."packSize", v.unit, v.qty,
        v_mrp, v_std_price, v."isDefault", true
      );

      -- SKU Channel Prices
      INSERT INTO public.sku_channel_prices (organization_id, sku_id, channel_id, standard_price, minimum_price, is_active) VALUES
        (c_org_id, v_sku_id, c_retail_ch, v_std_price, v_min_price, true),
        (c_org_id, v_sku_id, c_wholesale_ch, round(v_std_price * 0.90), round(v_std_price * 0.85), true),
        (c_org_id, v_sku_id, c_customer_ch, v_std_price, round(v_std_price * 0.95), true);
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object(
    'old_products_deleted', v_old_products_deleted,
    'old_skus_deleted', v_old_skus_deleted,
    'orders_deleted', v_orders_deleted,
    'invoices_deleted', v_invoices_deleted,
    'payments_deleted', v_payments_deleted,
    'dependent_records_cleaned', v_dependent_cleaned,
    'new_products_created', v_p_idx,
    'new_skus_created', v_s_idx,
    'new_sku_channel_prices_created', v_s_idx * 3,
    'new_product_channel_prices_created', v_p_idx * 3
  );
END;
$body$;

-- Execute automatically if organization and sales channels exist
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.organizations WHERE id = '00000000-0000-0000-0000-000000000001')
     AND EXISTS (SELECT 1 FROM public.sales_channels WHERE id = 'c1000000-0000-0000-0000-000000000001') THEN
    PERFORM public.perform_madhav_catalogue_reset();
  END IF;
END $$;
