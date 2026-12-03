import { rpc, supabase } from './supabase';

export type CustomerAddress = {
  id: number; label: string; address: string; lat: number; lng: number; notes: string | null; is_default: boolean;
};
export type PriceItem = { id: number; name: string; sort: number; price: number | null };
export type CustomerOrder = {
  id: number; customer: string; items: number; stage: number | null; urgent: boolean;
  requested_at: string | null; delivered_at: string | null; cancelled_at: string | null;
  amount: number | null; address: string | null; notes: string | null;
  lines: { name: string; qty: number; price?: number | null }[] | null;
  pickup_accepted_at: string | null; collected_at: string | null; times: string[] | null; pickup_window: string | null;
};

export async function loadAddresses(): Promise<CustomerAddress[]> {
  const { data, error } = await supabase.from('customer_addresses')
    .select('id,label,address,lat,lng,notes,is_default').order('is_default', { ascending: false }).order('id', { ascending: false });
  if (error) throw error;
  return (data ?? []) as CustomerAddress[];
}
export async function saveAddress(input: { label: string; address: string; lat: number; lng: number; notes: string }) {
  return rpc<CustomerAddress>('customer_save_address', {
    p_label: input.label, p_address: input.address, p_lat: input.lat, p_lng: input.lng,
    p_notes: input.notes || null, p_is_default: true,
  });
}
export async function loadPriceItems(): Promise<PriceItem[]> {
  const { data, error } = await supabase.from('price_items').select('id,name,sort,price').order('sort').order('id');
  if (error) throw error;
  return (data ?? []) as PriceItem[];
}
export async function loadOrders(): Promise<CustomerOrder[]> {
  const { data, error } = await supabase.from('orders')
    .select('id,customer,items,stage,urgent,requested_at,delivered_at,cancelled_at,amount,address,notes,lines,pickup_accepted_at,collected_at,times,pickup_window')
    .eq('source', 'customer').order('id', { ascending: false }).limit(100);
  if (error) throw error;
  return (data ?? []) as CustomerOrder[];
}
export async function createOrder(addressId: number, lines: { item_id: number; qty: number }[], notes: string, pickupWindow: string) {
  return rpc<CustomerOrder>('customer_create_order', {
    p_address_id: addressId, p_lines: lines, p_notes: notes.trim() || null, p_pickup_window: pickupWindow,
  });
}
export async function cancelOrder(id: number) {
  return rpc<CustomerOrder>('customer_cancel', { p_id: id });
}
export function orderStatus(order: CustomerOrder) {
  if (order.cancelled_at) return 'ملغي';
  if (order.delivered_at) return 'تم التوصيل';
  if (order.stage == null) return order.pickup_accepted_at ? 'المندوب في الطريق' : 'بانتظار مندوب';
  if (order.stage === 0) return 'تم الاستلام منكم';
  if (order.stage === 1) return 'في الطريق للمغسلة';
  if (order.stage === 2) return 'قيد الغسيل';
  if (order.stage === 3) return 'جاهز للتوصيل';
  if (order.stage === 4) return 'في الطريق إليكم';
  return 'قيد المعالجة';
}
