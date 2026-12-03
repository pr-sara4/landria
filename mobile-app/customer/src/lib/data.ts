import { rpc, supabase } from './supabase';

export type Branch = { id: number; name: string; address: string; active: boolean };
export type PriceItem = { id: number; name: string; sort: number; price: number | null };
export type CustomerOrder = {
  id: number; customer: string; items: number; stage: number | null; urgent: boolean;
  requested_at: string | null; delivered_at: string | null; cancelled_at: string | null;
  amount: number | null; branch_name: string | null; notes: string | null;
  lines: { name: string; qty: number; price?: number | null }[] | null;
  pickup_accepted_at: string | null; collected_at: string | null; times: string[] | null;
};

export async function loadBranches(): Promise<Branch[]> {
  const { data, error } = await supabase.from('branches').select('id,name,address,active').eq('active', true).order('created_at');
  if (error) throw error;
  return (data ?? []) as Branch[];
}
export async function loadPriceItems(): Promise<PriceItem[]> {
  const { data, error } = await supabase.from('price_items').select('id,name,sort,price').order('sort').order('id');
  if (error) throw error;
  return (data ?? []) as PriceItem[];
}
export async function loadOrders(): Promise<CustomerOrder[]> {
  const { data, error } = await supabase.from('orders').select('id,customer,items,stage,urgent,requested_at,delivered_at,cancelled_at,amount,branch_name,notes,lines,pickup_accepted_at,collected_at,times')
    .eq('source', 'hotel').order('id', { ascending: false }).limit(100);
  if (error) throw error;
  return (data ?? []) as CustomerOrder[];
}
export async function createOrder(branchId: number, lines: { item_id: number; qty: number }[], urgent: boolean, notes: string) {
  return rpc<CustomerOrder>('hotel_create_order', {
    p_branch_id: branchId, p_lines: lines, p_urgent: urgent, p_notes: notes.trim() || null,
  });
}
export async function cancelOrder(id: number) {
  return rpc<CustomerOrder>('hotel_cancel', { p_id: id });
}
export function orderStatus(order: CustomerOrder) {
  if (order.cancelled_at) return 'ملغي';
  if (order.delivered_at) return 'مكتمل';
  if (order.stage == null) return order.pickup_accepted_at ? 'المندوب في الطريق' : 'بانتظار مندوب';
  if (order.stage === 0) return 'تم الاستلام';
  if (order.stage === 1) return 'في الطريق للمغسلة';
  if (order.stage === 2) return 'قيد الغسيل';
  if (order.stage === 3) return 'جاهز للتوصيل';
  if (order.stage === 4) return 'في الطريق إليكم';
  return 'قيد المعالجة';
}
