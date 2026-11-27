'use client';

import { useState, useEffect, useCallback } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db';
import { syncPosOrders, fetchWithAuth } from '@/lib/sync';
import { useToast } from '@/components/ui/toast-provider';
import { useCurrency } from '@/lib/currency';
import { useAuth } from '@/lib/auth-provider';
import { Calendar, UtensilsCrossed, CheckCircle2, Clock, Download, Printer } from 'lucide-react';
import { downloadCSV, exportElementToPdf, triggerFullPagePrint } from '@/utils/export';

type OrderItem = {
  id: string;
  quantity: number;
  notes: string | null;
  status: string;
  returnRequest?: { id: string; status: string };
  menuItem: { name: string; type: string; price?: number };
};

type ItemBreakdownRow = {
  id: string;
  name: string;
  categoryName: string;
  unitPrice: number;
  quantity: number;
  revenue: number;
};

type DeptOrderHistory = {
  id: string;
  orderStatus: string;
  createdAt: string;
  destinationLabel: string;
  serverName: string;
  deptRevenue: number;
  items: Array<{
    id: string;
    name: string;
    categoryName: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
    status: string;
    notes: string | null;
  }>;
};

export default function BarPage() {
  const { user } = useAuth();
  const { format } = useCurrency();
  const { showToast } = useToast();
  const orders = useLiveQuery(() => db.posOrders.toArray()) || [];
  const [confirmingReturnId, setConfirmingReturnId] = useState<string | null>(null);
  const [kitchenNote, setKitchenNote] = useState('');

  const todayStr = new Date().toISOString().split('T')[0];
  const [datePreset, setDatePreset] = useState<'TODAY' | 'THIS_WEEK' | 'LAST_7' | 'THIS_MONTH' | 'CUSTOM'>('TODAY');
  const [startDate, setStartDate] = useState<string>(todayStr);
  const [endDate, setEndDate] = useState<string>(todayStr);

  const [stats, setStats] = useState<{
    totalOrders: number;
    totalOrderTickets?: number;
    totalRevenue: number;
    itemBreakdown?: ItemBreakdownRow[];
    orders?: DeptOrderHistory[];
  }>({
    totalOrders: 0,
    totalOrderTickets: 0,
    totalRevenue: 0,
    itemBreakdown: [],
    orders: [],
  });

  // Check if user is Manager, Admin, Super Admin, or CEO
  const userRoles = (() => {
    const fromAuth = (user?.roles || []).map((r: any) =>
      (typeof r === 'string' ? r : r?.name || '').toUpperCase()
    );
    if (fromAuth.length > 0) return fromAuth;
    if (typeof window !== 'undefined') {
      try {
        const stored = JSON.parse(localStorage.getItem('user_roles') || '[]');
        return stored.map((r: any) => (typeof r === 'string' ? r : r?.name || '').toUpperCase());
      } catch {
        return [];
      }
    }
    return [];
  })();

  const canViewDateRange = userRoles.some((r: string) =>
    ['SUPER_ADMIN', 'ADMIN', 'CEO', 'MANAGER'].includes(r)
  );

  const formatDateYMD = (d: Date) => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const applyPreset = (preset: 'TODAY' | 'THIS_WEEK' | 'LAST_7' | 'THIS_MONTH') => {
    const now = new Date();
    let s = formatDateYMD(now);
    let e = formatDateYMD(now);
    if (preset === 'LAST_7') {
      const start = new Date(now);
      start.setDate(now.getDate() - 6);
      s = formatDateYMD(start);
    } else if (preset === 'THIS_WEEK') {
      const day = now.getDay();
      const diffToMonday = day === 0 ? -6 : 1 - day;
      const start = new Date(now);
      start.setDate(now.getDate() + diffToMonday);
      const end = new Date(start);
      end.setDate(start.getDate() + 6);
      s = formatDateYMD(start);
      e = formatDateYMD(end);
    } else if (preset === 'THIS_MONTH') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      s = formatDateYMD(start);
      e = formatDateYMD(end);
    }
    setDatePreset(preset);
    setStartDate(s);
    setEndDate(e);
  };

  const fetchOrders = useCallback(async (sDate = startDate, eDate = endDate) => {
    try {
      if (navigator.onLine) {
        await syncPosOrders();
        try {
          const qs = canViewDateRange && sDate && eDate ? `?start=${sDate}&end=${eDate}` : '';
          const res = await fetchWithAuth(`/api/v1/pos/stats/bar${qs}`);
          if (res.ok) {
            const data = await res.json();
            const payload = data.data !== undefined ? data.data : data;
            if (payload && payload.totalOrders !== undefined) {
              setStats(payload);
            }
          }
        } catch (err) {
          console.error('Failed to fetch stats:', err);
        }
      }
    } catch (err) {
      console.error(err);
    }
  }, [startDate, endDate, canViewDateRange]);

  useEffect(() => {
    fetchOrders(startDate, endDate);
    const interval = setInterval(() => fetchOrders(startDate, endDate), 4000);
    return () => clearInterval(interval);
  }, [fetchOrders, startDate, endDate]);

  const updateStatus = async (itemId: string, newStatus: string) => {
    try {
      const allOrders = await db.posOrders.toArray();
      let foundOrder = null;
      for (const order of allOrders) {
        const hasItem = order.items?.some((i: any) => i.id === itemId);
        if (hasItem) {
          foundOrder = order;
          break;
        }
      }

      if (foundOrder) {
        foundOrder.items = foundOrder.items.map((i: any) =>
          i.id === itemId ? { ...i, status: newStatus } : i
        );
        await db.posOrders.put(foundOrder);
      }

      if (navigator.onLine) {
        try {
          const res = await fetchWithAuth(`/api/v1/pos/order-items/${itemId}/status`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: newStatus }),
          });
          if (!res.ok) {
            await db.syncQueue.add({
              url: `/api/v1/pos/order-items/${itemId}/status`,
              method: 'PATCH',
              payload: { status: newStatus },
              createdAt: Date.now(),
              status: 'PENDING',
              retryCount: 0,
            });
          }
        } catch {
          await db.syncQueue.add({
            url: `/api/v1/pos/order-items/${itemId}/status`,
            method: 'PATCH',
            payload: { status: newStatus },
            createdAt: Date.now(),
            status: 'PENDING',
            retryCount: 0,
          });
        }
      } else {
        await db.syncQueue.add({
          url: `/api/v1/pos/order-items/${itemId}/status`,
          method: 'PATCH',
          payload: { status: newStatus },
          createdAt: Date.now(),
          status: 'PENDING',
          retryCount: 0,
        });
      }

      showToast('Status updated', 'success', 'Success');
      fetchOrders(startDate, endDate);
    } catch {
      showToast('Failed to update status', 'error', 'Error');
    }
  };

  const confirmReturn = async (itemId: string, returnId?: string) => {
    try {
      const allOrders = await db.posOrders.toArray();
      let foundOrder = null;
      for (const order of allOrders) {
        const item = (order as any).items?.find(
          (i: any) => i.id === itemId || (returnId && i.returnRequest?.id === returnId)
        );
        if (item) {
          foundOrder = order;
          break;
        }
      }

      if (foundOrder) {
        (foundOrder as any).items = (foundOrder as any).items.map((i: any) => {
          if (i.id === itemId || (returnId && i.returnRequest?.id === returnId)) {
            return {
              ...i,
              status: 'RETURN_REQUESTED',
              returnRequest: { ...(i.returnRequest || {}), status: 'PENDING_APPROVAL' },
            };
          }
          return i;
        });
        await db.posOrders.put(foundOrder);
      }

      if (navigator.onLine) {
        try {
          const res = await fetchWithAuth(`/api/v1/pos/order-items/${itemId}/confirm-return`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ kitchenNote }),
          });
          if (!res.ok) throw new Error('confirm-return failed');
        } catch {
          await db.syncQueue.add({
            url: `/api/v1/pos/order-items/${itemId}/confirm-return`,
            method: 'POST',
            payload: { kitchenNote },
            createdAt: Date.now(),
            status: 'PENDING',
            retryCount: 0,
          });
        }
      } else {
        await db.syncQueue.add({
          url: `/api/v1/pos/order-items/${itemId}/confirm-return`,
          method: 'POST',
          payload: { kitchenNote },
          createdAt: Date.now(),
          status: 'PENDING',
          retryCount: 0,
        });
      }

      showToast('Return confirmed and sent to manager', 'success', 'Success');
      setConfirmingReturnId(null);
      setKitchenNote('');
      fetchOrders(startDate, endDate);
    } catch {
      showToast('Failed to confirm return', 'error');
    }
  };

  const handleExport = async (exportType: 'pdf' | 'csv' | 'print') => {
    if (!canViewDateRange) return;
    const fileLabel = `Bar-Report-${startDate}-to-${endDate}`;
    if (exportType === 'print') {
      triggerFullPagePrint();
    } else if (exportType === 'pdf') {
      const el = document.querySelector('.bar-layout') as HTMLElement;
      if (el) {
        await exportElementToPdf(el, fileLabel);
      }
    } else if (exportType === 'csv') {
      const rows = (stats?.itemBreakdown || []).map((r) => ({
        Item: r.name,
        Category: r.categoryName,
        QuantityOrdered: r.quantity,
        UnitPrice: Number(r.unitPrice || 0).toFixed(2),
        TotalRevenue: Number(r.revenue || 0).toFixed(2),
        Period: `${startDate} to ${endDate}`,
      }));
      downloadCSV(rows, fileLabel);
    }
  };

  // Active KDS tickets waiting for preparation / delivery
  const activeDeptOrders = orders
    .filter((o: any) => !['PAID', 'BILLED_TO_ROOM', 'CANCELLED', 'SERVED'].includes(o.status))
    .map((o: any) => ({
      ...o,
      items: (o.items || []).filter(
        (i: any) =>
          (i.menuItem?.type === 'DRINK' || i.menuItem?.type === 'BAR') &&
          !['SERVED', 'DELIVERED', 'RETURNED', 'CANCELLED'].includes(i.status) &&
          i.returnRequest?.status !== 'PENDING_APPROVAL'
      ),
    }))
    .filter((o: any) => o.items.length > 0);

  const periodLabel =
    !canViewDateRange || datePreset === 'TODAY'
      ? 'Today'
      : datePreset === 'THIS_WEEK'
        ? 'This Week'
        : datePreset === 'LAST_7'
          ? 'Last 7 Days'
          : datePreset === 'THIS_MONTH'
            ? 'This Month'
            : `${startDate} to ${endDate}`;

  const itemBreakdown = stats?.itemBreakdown || [];
  const allPeriodOrders = stats?.orders || [];

  return (
    <div className="bar-layout">
      {/* Date Range Filter ? Visible ONLY for Managers, Admin, Super Admin & CEO */}
      {canViewDateRange && (
        <div
          style={{
            background: 'hsl(222, 35%, 13%)',
            border: '1px solid hsl(217, 20%, 24%)',
            borderRadius: '10px',
            padding: '14px 16px',
            marginBottom: '20px',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: 'hsl(215, 20%, 75%)', fontSize: '0.85rem', fontWeight: 600 }}>
              <Calendar size={16} style={{ color: 'hsl(43, 96%, 56%)' }} />
              Date Range:
            </span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setDatePreset('CUSTOM');
              }}
              style={{
                background: 'hsl(222, 35%, 9%)',
                border: '1px solid hsl(217, 20%, 28%)',
                color: 'white',
                borderRadius: '6px',
                padding: '6px 10px',
                fontSize: '0.82rem',
              }}
            />
            <span style={{ color: 'hsl(215, 20%, 55%)', fontSize: '0.82rem' }}>to</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setDatePreset('CUSTOM');
              }}
              style={{
                background: 'hsl(222, 35%, 9%)',
                border: '1px solid hsl(217, 20%, 28%)',
                color: 'white',
                borderRadius: '6px',
                padding: '6px 10px',
                fontSize: '0.82rem',
              }}
            />
            <button
              type="button"
              onClick={() => fetchOrders(startDate, endDate)}
              style={{
                background: 'hsl(190, 90%, 40%)',
                color: 'white',
                border: 'none',
                borderRadius: '6px',
                padding: '6px 14px',
                fontSize: '0.82rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Apply
            </button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {(
              [
                { key: 'TODAY', label: 'Today' },
                { key: 'LAST_7', label: 'Last 7 Days' },
                { key: 'THIS_WEEK', label: 'This Week' },
                { key: 'THIS_MONTH', label: 'This Month' },
              ] as const
            ).map((btn) => (
              <button
                key={btn.key}
                type="button"
                onClick={() => applyPreset(btn.key)}
                style={{
                  background: datePreset === btn.key ? 'rgba(234, 179, 8, 0.2)' : 'hsl(222, 35%, 18%)',
                  color: datePreset === btn.key ? '#facc15' : 'hsl(215, 20%, 75%)',
                  border: datePreset === btn.key ? '1px solid rgba(234, 179, 8, 0.5)' : '1px solid hsl(217, 20%, 26%)',
                  borderRadius: '6px',
                  padding: '6px 12px',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {btn.label}
              </button>
            ))}
          </div>

          <div className="no-print" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
            <button
              type="button"
              onClick={() => handleExport('pdf')}
              style={{
                background: 'hsl(222, 35%, 18%)',
                color: '#38bdf8',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                borderRadius: '6px',
                padding: '6px 12px',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
              }}
              title="Download Full PDF Report"
            >
              <Download size={14} /> PDF
            </button>
            <button
              type="button"
              onClick={() => handleExport('csv')}
              style={{
                background: 'hsl(222, 35%, 18%)',
                color: '#facc15',
                border: '1px solid rgba(250, 204, 21, 0.35)',
                borderRadius: '6px',
                padding: '6px 12px',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
              }}
              title="Download CSV Report"
            >
              <Download size={14} /> CSV
            </button>
            <button
              type="button"
              onClick={() => handleExport('print')}
              style={{
                background: 'hsl(222, 35%, 18%)',
                color: '#e2e8f0',
                border: '1px solid hsl(217, 20%, 30%)',
                borderRadius: '6px',
                padding: '6px 12px',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
              }}
              title="Print Full Report"
            >
              <Printer size={14} /> Print
            </button>
          </div>
        </div>
      )}

      {/* Top KPI Cards */}
      <div className="stats-cards" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '20px', marginBottom: '24px' }}>
        <div className="stat-card" style={{ background: 'hsl(222, 35%, 15%)', padding: '20px', borderRadius: '8px', border: '1px solid hsl(217, 20%, 25%)' }}>
          <h3 style={{ color: 'hsl(215, 20%, 65%)', fontSize: '0.875rem', margin: '0 0 8px 0' }}>
            Bar Orders ({periodLabel})
          </h3>
          <p style={{ color: 'white', fontSize: '1.5rem', fontWeight: 'bold', margin: 0 }}>{stats?.totalOrders || 0}</p>
        </div>
        <div className="stat-card" style={{ background: 'hsl(222, 35%, 15%)', padding: '20px', borderRadius: '8px', border: '1px solid hsl(217, 20%, 25%)' }}>
          <h3 style={{ color: 'hsl(215, 20%, 65%)', fontSize: '0.875rem', margin: '0 0 8px 0' }}>
            Bar Revenue Generated ({periodLabel})
          </h3>
          <p style={{ color: 'hsl(43,96%,56%)', fontSize: '1.5rem', fontWeight: 'bold', margin: 0 }}>{format(stats?.totalRevenue || 0)}</p>
        </div>
      </div>

      {/* Live Preparation Queue */}
      <h2>Bar Management Screen — Active Queue ({activeDeptOrders.length})</h2>

      <div className="ticket-grid">
        {activeDeptOrders.length === 0 && <p className="no-tickets">No active drink orders waiting in preparation.</p>}

        {activeDeptOrders.map((order: any) => (
          <div key={order.id} className="ticket">
            <div className="ticket-header">
              <span className="ticket-table">Table {order.table?.number || 'Takeout'}</span>
              <span className="ticket-id">
                #{order.id.split('-')[0]} • {new Date(order.createdAt || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
            <div style={{ fontSize: '0.8rem', color: 'hsl(215, 20%, 65%)', marginBottom: '12px', padding: '0 16px' }}>
              Staff: {order.user ? `${order.user.firstName} ${order.user.lastName}` : 'Unknown'}
            </div>

            {order.notes && (
              <div style={{ padding: '8px 16px', background: 'hsl(35, 90%, 15%)', color: 'hsl(35, 90%, 70%)', borderTop: '1px solid hsl(35, 90%, 25%)', borderBottom: '1px solid hsl(35, 90%, 25%)', fontSize: '0.9rem', marginBottom: '12px' }}>
                <strong style={{ display: 'block', color: 'hsl(35, 90%, 60%)', fontSize: '0.8rem', textTransform: 'uppercase', marginBottom: '4px' }}>Special Request</strong>
                {order.notes}
              </div>
            )}

            <div className="ticket-items">
              {order.items.map((item: OrderItem) => (
                <div key={item.id} className={`t-item status-${item.status.toLowerCase()}`}>
                  <div className="t-item-main">
                    <span className="qty">{item.quantity}x</span>
                    <span className="name">{item.menuItem.name}</span>
                  </div>

                  <div className="t-actions">
                    {item.status === 'PENDING' && (
                      <div style={{ display: 'flex', gap: '8px', width: '100%' }}>
                        <button onClick={() => updateStatus(item.id, 'COOKING')} style={{ flex: 1 }}>Start Preparing</button>
                        <button onClick={() => updateStatus(item.id, 'READY')} className="ready-btn" style={{ flex: 1 }}>Mark Ready</button>
                      </div>
                    )}
                    {item.status === 'COOKING' && (
                      <button onClick={() => updateStatus(item.id, 'READY')} className="ready-btn">Mark Ready</button>
                    )}
                    {item.status === 'READY' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', width: '100%' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '6px', background: 'rgba(34, 197, 94, 0.15)', borderRadius: '4px', border: '1px solid rgba(34, 197, 94, 0.3)' }}>
                          <span style={{ color: 'hsl(142, 76%, 60%)', fontSize: '0.85rem', fontWeight: 600 }}>Ready for Delivery</span>
                        </div>
                        <button onClick={() => updateStatus(item.id, 'SERVED')} style={{ background: 'hsl(142, 76%, 36%)', color: 'white' }}>Serve Direct</button>
                      </div>
                    )}
                    {item.status === 'RETURN_REQUESTED' && item.returnRequest && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%', marginTop: '8px' }}>
                        {confirmingReturnId === item.returnRequest.id ? (
                          <>
                            <input
                              type="text"
                              placeholder="Add a note (optional)"
                              className="form-input"
                              value={kitchenNote}
                              onChange={(e) => setKitchenNote(e.target.value)}
                              style={{ padding: '6px', fontSize: '0.9rem' }}
                            />
                            <div style={{ display: 'flex', gap: '8px' }}>
                              <button onClick={() => confirmReturn(item.id, item.returnRequest?.id)} className="btn-success btn-sm flex-1">Confirm</button>
                              <button onClick={() => setConfirmingReturnId(null)} className="btn-secondary btn-sm">Cancel</button>
                            </div>
                          </>
                        ) : (
                          <button onClick={() => setConfirmingReturnId(item.returnRequest!.id)} style={{ background: 'hsl(30, 90%, 50%)', color: 'white' }}>Review Return</button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Types of Food / Drinks Ordered Breakdown */}
      <div style={{ marginTop: '28px', background: 'hsl(222, 35%, 13%)', border: '1px solid hsl(217, 20%, 22%)', borderRadius: '10px', padding: '20px' }}>
        <h3 style={{ color: 'white', margin: '0 0 14px 0', fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <UtensilsCrossed size={18} style={{ color: 'hsl(43, 96%, 56%)' }} />
          Types of Drinks Ordered ({periodLabel})
        </h3>
        {itemBreakdown.length === 0 ? (
          <p style={{ color: 'hsl(215, 20%, 60%)', margin: 0, fontSize: '0.9rem' }}>
            No items recorded for this period.
          </p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid hsl(217, 20%, 24%)', color: 'hsl(215, 20%, 65%)', textAlign: 'left', fontSize: '0.78rem', textTransform: 'uppercase' }}>
                  <th style={{ padding: '10px 12px' }}>Drink Item</th>
                  <th style={{ padding: '10px 12px' }}>Category</th>
                  <th style={{ padding: '10px 12px', textAlign: 'center' }}>Qty Ordered</th>
                  <th style={{ padding: '10px 12px', textAlign: 'right' }}>Unit Price</th>
                  <th style={{ padding: '10px 12px', textAlign: 'right' }}>Total Revenue</th>
                </tr>
              </thead>
              <tbody>
                {itemBreakdown.map((row) => (
                  <tr key={row.id} style={{ borderBottom: '1px solid hsl(217, 20%, 18%)', color: 'white' }}>
                    <td style={{ padding: '10px 12px', fontWeight: 600 }}>{row.name}</td>
                    <td style={{ padding: '10px 12px', color: 'hsl(215, 20%, 65%)' }}>{row.categoryName}</td>
                    <td style={{ padding: '10px 12px', textAlign: 'center', fontWeight: 700, color: 'hsl(200, 96%, 56%)' }}>{row.quantity}x</td>
                    <td style={{ padding: '10px 12px', textAlign: 'right', color: 'hsl(215, 20%, 75%)' }}>{format(row.unitPrice)}</td>
                    <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 700, color: '#4ade80' }}>{format(row.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* All Orders History List (Active + Served/Completed) */}
      <div style={{ marginTop: '24px', marginBottom: '32px', background: 'hsl(222, 35%, 13%)', border: '1px solid hsl(217, 20%, 22%)', borderRadius: '10px', padding: '20px' }}>
        <h3 style={{ color: 'white', margin: '0 0 16px 0', fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <CheckCircle2 size={18} style={{ color: '#4ade80' }} />
          All Bar Orders ({periodLabel} • {allPeriodOrders.length} Orders)
        </h3>
        {allPeriodOrders.length === 0 ? (
          <p style={{ color: 'hsl(215, 20%, 60%)', margin: 0, fontSize: '0.9rem' }}>
            No orders found for this period.
          </p>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '16px' }}>
            {allPeriodOrders.map((ord) => {
              const isSettled = ord.orderStatus === 'PAID' || ord.orderStatus === 'BILLED_TO_ROOM';
              const isServed = ord.orderStatus === 'SERVED' || ord.items.every((i) => i.status === 'SERVED' || i.status === 'DELIVERED');
              return (
                <div
                  key={ord.id}
                  style={{
                    background: 'hsl(220, 30%, 11%)',
                    border: '1px solid hsl(217, 20%, 20%)',
                    borderRadius: '8px',
                    padding: '14px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '10px',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                      <span style={{ color: 'white', fontWeight: 700, fontSize: '1rem' }}>{ord.destinationLabel}</span>
                      <span
                        style={{
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: '4px',
                          background: isSettled
                            ? 'rgba(34, 197, 94, 0.2)'
                            : isServed
                              ? 'rgba(59, 130, 246, 0.2)'
                              : 'rgba(234, 179, 8, 0.2)',
                          color: isSettled ? '#4ade80' : isServed ? '#60a5fa' : '#facc15',
                        }}
                      >
                        {ord.orderStatus === 'BILLED_TO_ROOM' ? 'BILLED TO ROOM' : ord.orderStatus}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'hsl(215, 20%, 60%)', marginBottom: '10px', display: 'flex', justifyContent: 'space-between' }}>
                      <span>#{ord.id.substring(0, 8).toUpperCase()} • Staff: {ord.serverName}</span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <Clock size={12} />
                        {new Date(ord.createdAt).toLocaleDateString()} {new Date(ord.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>

                    <div style={{ borderTop: '1px dashed hsl(217, 20%, 22%)', paddingTop: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {ord.items.map((it) => (
                        <div key={it.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.88rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ color: 'hsl(200, 96%, 56%)', fontWeight: 700 }}>{it.quantity}x</span>
                            <span style={{ color: 'white' }}>{it.name}</span>
                            <span
                              style={{
                                fontSize: '0.65rem',
                                padding: '1px 5px',
                                borderRadius: '3px',
                                background:
                                  it.status === 'SERVED' || it.status === 'DELIVERED'
                                    ? 'rgba(34, 197, 94, 0.15)'
                                    : it.status === 'READY'
                                      ? 'rgba(59, 130, 246, 0.15)'
                                      : 'rgba(234, 179, 8, 0.15)',
                                color:
                                  it.status === 'SERVED' || it.status === 'DELIVERED'
                                    ? '#4ade80'
                                    : it.status === 'READY'
                                      ? '#60a5fa'
                                      : '#facc15',
                              }}
                            >
                              {it.status}
                            </span>
                          </div>
                          <span style={{ color: 'hsl(215, 20%, 80%)', fontWeight: 600 }}>{format(it.lineTotal)}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div style={{ borderTop: '1px solid hsl(217, 20%, 22%)', paddingTop: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.8rem', color: 'hsl(215, 20%, 65%)' }}>Order Total</span>
                    <span style={{ fontSize: '1rem', fontWeight: 700, color: 'hsl(43, 96%, 56%)' }}>{format(ord.deptRevenue)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <style>{`
        .bar-layout {
          display: flex;
          flex-direction: column;
          padding-bottom: 32px;
        }
        .bar-layout h2 {
          color: white;
          margin-top: 0;
          margin-bottom: 16px;
        }
        .ticket-grid {
          display: flex;
          flex-wrap: wrap;
          gap: 24px;
          align-items: flex-start;
          padding-bottom: 12px;
        }
        .no-tickets {
          color: hsl(215, 20%, 65%);
          font-size: 1rem;
          margin: 4px 0 12px 0;
        }
        .ticket {
          width: 320px;
          background: hsl(220, 30%, 12%);
          border: 1px solid hsl(217, 20%, 16%);
          border-radius: 8px;
          overflow: hidden;
        }
        .ticket-header {
          background: hsl(222, 35%, 10%);
          padding: 16px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          border-bottom: 1px solid hsl(217, 20%, 16%);
        }
        .ticket-table {
          color: white;
          font-size: 1.25rem;
          font-weight: 700;
        }
        .ticket-id {
          color: hsl(215, 20%, 50%);
          font-size: 0.85rem;
          font-family: monospace;
        }
        .ticket-items {
          padding: 16px;
          display: flex;
          flex-direction: column;
          gap: 16px;
        }
        .t-item {
          padding: 12px;
          border-radius: 6px;
          background: hsl(220, 25%, 14%);
          border-left: 4px solid transparent;
        }
        .t-item.status-pending { border-left-color: hsl(280, 84%, 60%); }
        .t-item.status-cooking { border-left-color: hsl(200, 96%, 56%); }
        .t-item.status-ready { border-left-color: hsl(142, 76%, 55%); opacity: 0.6; }
        .t-item-main {
          display: flex;
          gap: 12px;
          align-items: flex-start;
          font-size: 1.1rem;
          font-weight: 600;
          color: white;
          margin-bottom: 8px;
        }
        .qty { color: hsl(200, 96%, 56%); }
        .t-actions button {
          width: 100%;
          padding: 8px;
          border: 1px solid hsl(217, 20%, 20%);
          background: hsl(220, 25%, 18%);
          color: white;
          border-radius: 4px;
          cursor: pointer;
          font-weight: 500;
        }
        .t-actions button:hover { background: hsl(217, 20%, 22%); }
        .t-actions .ready-btn {
          background: hsl(142, 76%, 45%, 0.2);
          border-color: hsl(142, 76%, 55%);
          color: hsl(142, 76%, 60%);
        }
        .t-actions .ready-btn:hover { background: hsl(142, 76%, 45%, 0.3); }
      `}</style>
    </div>
  );
}
