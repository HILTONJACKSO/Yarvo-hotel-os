'use client';

import { useState, useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db';
import { syncOfflineMutations, downloadLatestData } from '@/lib/sync';
import { useRouter } from 'next/navigation';
import { Calendar, Clock, MapPin, Users, DollarSign, Search, Plus, CreditCard } from 'lucide-react';
import { useAuth } from '@/lib/auth-provider';
import { useCurrency } from '@/lib/currency';

const API_URL = '';

type EventSpace = {
  id: string;
  name: string;
  capacity: number;
  pricePerHour: number;
  pricePerDay: number;
  isActive: boolean;
};

type EventBooking = {
  id: string;
  spaceId: string;
  space?: EventSpace;
  guestName: string;
  guestEmail: string;
  guestPhone: string;
  eventType: string;
  attendeesCount: number;
  startTime: string;
  endTime: string;
  status: 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'COMPLETED';
  totalAmount: number;
  amountPaid: number;
  specialRequests: string;
};

export default function EventsPage() {
  const { user } = useAuth();
  const userRoles = (user?.roles || []).map((r: any) => 
    (typeof r === 'string' ? r : r?.name || '').toUpperCase()
  );
  // Apart from Admin, CEO, Manager - block all staff from editing or deleting Events list view and spaces
  const canManageEvents = userRoles.some(r => 
    ['ADMIN', 'SUPER_ADMIN', 'CEO', 'MANAGER'].includes(r)
  );

  const [stats, setStats] = useState({ totalOrders: 0, totalRevenue: 0 });

  const router = useRouter();
  const [activeTab, setActiveTab] = useState<'calendar' | 'bookings' | 'spaces'>('calendar');
  
  const [spaces, setSpaces] = useState<EventSpace[]>([]);
  const [bookings, setBookings] = useState<EventBooking[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    try {
      if (navigator.onLine) {
        fetch('/api/v1/events/stats/daily', { credentials: 'include' })
          .then(res => res.json())
          .then(data => setStats(data?.data || data))
          .catch(console.error);

        try {
          const [sRes, bRes] = await Promise.all([
            fetch('/api/v1/events/spaces', { credentials: 'include' }),
            fetch('/api/v1/events/bookings', { credentials: 'include' })
          ]);
          if (sRes.ok) {
            const sData = await sRes.json();
            const sArr = sData?.data || sData || [];
            if (Array.isArray(sArr)) {
              setSpaces(sArr);
              const serverIds = new Set(sArr.map((s: any) => s.id));
              const localSpaces = await db.eventSpaces.toArray();
              for (const ls of localSpaces) {
                if (!serverIds.has(ls.id)) {
                  await db.eventSpaces.delete(ls.id).catch(() => {});
                }
              }
              if (sArr.length > 0) {
                await db.eventSpaces.bulkPut(sArr).catch(() => {});
              }
            }
          }
          if (bRes.ok) {
            const bData = await bRes.json();
            const bArr = bData?.data || bData || [];
            if (Array.isArray(bArr)) {
              setBookings(bArr);
              const serverIds = new Set(bArr.map((b: any) => b.id));
              const localBookings = await db.eventBookings.toArray();
              for (const lb of localBookings) {
                if (!serverIds.has(lb.id)) {
                  await db.eventBookings.delete(lb.id).catch(() => {});
                }
              }
              if (bArr.length > 0) {
                await db.eventBookings.bulkPut(bArr).catch(() => {});
              }
            }
          }
        } catch (e) {
          console.error('Error fetching live events data:', e);
        }

        await downloadLatestData().catch(() => {});
      } else {
        const allSpaces = await db.eventSpaces.toArray();
        const allBookings = await db.eventBookings.toArray();
        setSpaces(allSpaces as any[]);
        setBookings(allBookings as any[]);
      }
    } catch (err) {
      console.error('Failed to fetch events data', err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="page-container">
      <div className="stats-cards" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '20px', marginBottom: '24px' }}>
        <div className="stat-card" style={{ background: 'hsl(222, 35%, 15%)', padding: '20px', borderRadius: '8px', border: '1px solid hsl(217, 20%, 25%)' }}>
          <h3 style={{ color: 'hsl(215, 20%, 65%)', fontSize: '0.875rem', margin: '0 0 8px 0' }}>Events Booked Today</h3>
          <p style={{ color: 'white', fontSize: '1.5rem', fontWeight: 'bold', margin: 0 }}>{stats?.totalOrders || 0}</p>
        </div>
        <div className="stat-card" style={{ background: 'hsl(222, 35%, 15%)', padding: '20px', borderRadius: '8px', border: '1px solid hsl(217, 20%, 25%)' }}>
          <h3 style={{ color: 'hsl(215, 20%, 65%)', fontSize: '0.875rem', margin: '0 0 8px 0' }}>Events Revenue Generated</h3>
          <p style={{ color: 'hsl(43,96%,56%)', fontSize: '1.5rem', fontWeight: 'bold', margin: 0 }}>${(stats?.totalRevenue || 0).toFixed(2)}</p>
        </div>
      </div>

      <div className="page-header">
        <h1 className="page-title">Event Management</h1>
        <p className="page-description">Manage event spaces, conference rooms, banquets, and reservations.</p>
      </div>

      <div className="tabs">
        <button 
          className={`tab ${activeTab === 'calendar' ? 'active' : ''}`}
          onClick={() => setActiveTab('calendar')}
        >
          Calendar
        </button>
        <button 
          className={`tab ${activeTab === 'bookings' ? 'active' : ''}`}
          onClick={() => setActiveTab('bookings')}
        >
          List View
        </button>
        <button 
          className={`tab ${activeTab === 'spaces' ? 'active' : ''}`}
          onClick={() => setActiveTab('spaces')}
        >
          Event Spaces
        </button>
      </div>

      {loading ? (
        <div style={{ padding: '2rem', textAlign: 'center', color: 'hsl(215, 20%, 65%)' }}>Loading...</div>
      ) : (
        <>
          {activeTab === 'calendar' && <CalendarTab bookings={bookings} spaces={spaces} refresh={fetchData} canManageEvents={canManageEvents} />}
          {activeTab === 'bookings' && <BookingsTab bookings={bookings} spaces={spaces} refresh={fetchData} canManageEvents={canManageEvents} />}
          {activeTab === 'spaces' && <SpacesTab spaces={spaces} refresh={fetchData} canManageEvents={canManageEvents} />}
        </>
      )}

        <style>{`
        .page-container { display: flex; flex-direction: column; gap: 32px; padding: 8px; color: #f8fafc; }
        .page-header { display: flex; flex-direction: column; gap: 8px; border-bottom: 1px solid hsl(217, 20%, 14%); padding-bottom: 16px; }
        .page-title { margin: 0; color: hsl(210, 40%, 96%); font-weight: 600; font-size: 1.5rem; }
        .page-description { margin: 0; color: hsl(215, 20%, 65%); font-size: 0.9375rem; }
        
        .tabs { display: flex; gap: 8px; background: hsl(222, 35%, 12%); padding: 4px; border-radius: 8px; border: 1px solid hsl(217, 20%, 18%); width: fit-content; }
        .tab { background: transparent; border: none; color: hsl(215, 20%, 65%); padding: 8px 16px; border-radius: 6px; cursor: pointer; font-size: 0.9375rem; transition: all 0.2s; font-weight: 500; }
        .tab:hover { color: hsl(210, 40%, 96%); }
        .tab.active { background: hsl(217, 20%, 20%); color: hsl(210, 40%, 96%); box-shadow: 0 2px 8px rgba(0,0,0,0.2); }
        
        .panel { background: hsl(222, 35%, 10%); border: 1px solid hsl(217, 20%, 18%); border-radius: 12px; padding: 24px; color: #f8fafc; }
        .panel h3 { margin: 0; color: hsl(210, 40%, 96%); font-size: 1.25rem; }
        
        .header-actions { display: flex; justify-content: space-between; align-items: center; margin-bottom: 24px; }
        
        .form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 24px; }
        .form-group { display: flex; flex-direction: column; gap: 8px; }
        .form-group.full { grid-column: span 2; }
        .form-group label { color: hsl(215, 20%, 65%); font-size: 0.875rem; font-weight: 500; }
        .form-input, .form-select { background: hsl(222, 35%, 12%); border: 1px solid hsl(217, 20%, 18%); color: white; padding: 10px 12px; border-radius: 6px; font-size: 0.9375rem; }
        .form-input:focus, .form-select:focus { outline: none; border-color: hsl(210, 100%, 50%); }
        
        .form-select { 
          appearance: none; 
          background-image: url("data:image/svg+xml;charset=UTF-8,%3csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='hsl(215, 20%, 65%)' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3e%3cpolyline points='6 9 12 15 18 9'%3e%3c/polyline%3e%3c/svg%3e");
          background-repeat: no-repeat;
          background-position: right 12px center;
          background-size: 16px;
          padding-right: 40px;
        }
        
        .btn-primary { background: hsl(210, 100%, 50%); color: white; border: none; padding: 10px 20px; border-radius: 6px; cursor: pointer; font-weight: 500; display: inline-flex; align-items: center; gap: 8px; }
        .btn-primary:hover { background: hsl(210, 100%, 45%); }
        .btn-secondary { background: hsl(217, 20%, 20%); color: white; border: 1px solid hsl(217, 20%, 30%); padding: 8px 16px; border-radius: 6px; cursor: pointer; font-size: 0.875rem; }
        
        .data-table { width: 100%; border-collapse: collapse; }
        .data-table th { text-align: left; padding: 12px 16px; color: hsl(215, 20%, 65%); font-size: 0.875rem; font-weight: 500; border-bottom: 1px solid hsl(217, 20%, 18%); }
        .data-table td { padding: 16px; border-bottom: 1px solid hsl(217, 20%, 14%); color: hsl(210, 40%, 96%); font-size: 0.9375rem; }
        .data-table tbody tr:hover { background: hsl(222, 35%, 12%); }
        
        .status-badge { display: inline-block; padding: 4px 10px; border-radius: 12px; font-size: 0.75rem; font-weight: 600; text-transform: capitalize; }
        .status-badge.confirmed { background: hsl(142, 60%, 20%); color: hsl(142, 70%, 70%); }
        .status-badge.pending { background: hsl(35, 60%, 20%); color: hsl(35, 70%, 70%); }
        .status-badge.cancelled { background: hsl(0, 60%, 20%); color: hsl(0, 70%, 70%); }
        .status-badge.completed { background: hsl(210, 60%, 20%); color: hsl(210, 70%, 70%); }
        
        .table-responsive { width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; }
        
        .modal-overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.6); backdrop-filter: blur(4px); display: flex; align-items: center; justify-content: center; z-index: 50; padding: 24px; }
        .modal-content { background: hsl(222, 35%, 10%); border: 1px solid hsl(217, 20%, 18%); border-radius: 12px; width: 500px; max-width: 100%; display: flex; flex-direction: column; max-height: 100%; box-shadow: 0 10px 40px rgba(0,0,0,0.5); }
        .modal-header { padding: 24px 24px 16px; flex-shrink: 0; }
        .modal-header h3 { margin: 0; color: white; font-size: 1.25rem; }
        .modal-body { padding: 0 24px; overflow-y: auto; flex-grow: 1; }
        .modal-footer { padding: 16px 24px 24px; display: flex; justify-content: flex-end; gap: 12px; flex-shrink: 0; border-top: 1px solid hsl(217, 20%, 14%); margin-top: 16px; }

        @media (max-width: 768px) {
          .page-container { padding: 4px; gap: 20px; }
          .panel { padding: 16px; border-radius: 10px; }
          .header-actions { flex-direction: column; align-items: stretch; gap: 12px; }
          .header-actions .btn-primary { justify-content: center; width: 100%; }
          .tabs { width: 100%; display: flex; overflow-x: auto; }
          .tab { flex: 1; text-align: center; white-space: nowrap; font-size: 0.85rem; padding: 8px 10px; }
          .form-grid { grid-template-columns: 1fr; }
          .form-group.full { grid-column: span 1; }
          .modal-overlay { padding: 12px; }
          .modal-content { max-height: 92vh; }
          .data-table th, .data-table td { padding: 12px 10px; font-size: 0.85rem; }
        }
      `}</style>
    </div>
  );
}

// -----------------------------------------------------------------------------
// CALENDAR TAB
// -----------------------------------------------------------------------------
function CalendarTab({ bookings, spaces, refresh, canManageEvents }: { bookings: EventBooking[], spaces: EventSpace[], refresh: () => void, canManageEvents?: boolean }) {
  // Simple grouping by Date
  const groupedBookings = bookings.reduce((acc, booking) => {
    // Group by standard YYYY-MM-DD to avoid timezone/locale parse errors on 'new Date(string)'
    const date = new Date(booking.startTime).getFullYear() + '-' + String(new Date(booking.startTime).getMonth() + 1).padStart(2, '0') + '-' + String(new Date(booking.startTime).getDate()).padStart(2, '0');
    if (!acc[date]) acc[date] = [];
    acc[date].push(booking);
    return acc;
  }, {} as Record<string, EventBooking[]>);

  const sortedDates = Object.keys(groupedBookings).sort((a, b) => new Date(a).getTime() - new Date(b).getTime());

  return (
    <div className="panel">
      <div className="header-actions">
        <h3>Booking Calendar (Schedule)</h3>
      </div>
      
      {sortedDates.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '2rem', color: 'hsl(215, 20%, 65%)' }}>No scheduled events.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {sortedDates.map(date => (
            <div key={date} style={{ border: '1px solid hsl(215, 20%, 28%)', borderRadius: '8px', overflow: 'hidden' }}>
              <div style={{ backgroundColor: 'hsl(217, 30%, 22%)', color: '#ffffff', padding: '12px 16px', fontWeight: 700, borderBottom: '1px solid hsl(215, 20%, 28%)' }}>
                {new Date(date + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
              </div>
              <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {groupedBookings[date].map(b => (
                  <div key={b.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'hsl(220, 28%, 15%)', border: '1px solid hsl(217, 20%, 24%)', padding: '14px 16px', borderRadius: '8px', color: '#ffffff' }}>
                    <div>
                      <div style={{ fontWeight: 700, color: '#60a5fa', fontSize: '0.9rem' }}>
                        {new Date(b.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} - {new Date(b.endTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </div>
                      <div style={{ fontSize: '1.1rem', marginTop: '4px', color: '#ffffff', fontWeight: 700 }}>{b.eventType} <span style={{ color: '#cbd5e1', fontWeight: 500 }}>({b.guestName})</span></div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#e2e8f0', fontWeight: 600, justifyContent: 'flex-end' }}>
                        <MapPin size={14} style={{ color: '#facc15' }} /> {b.space?.name || 'Event Space'}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#cbd5e1', justifyContent: 'flex-end', marginTop: '4px' }}>
                        <Users size={14} style={{ color: '#38bdf8' }} /> {b.attendeesCount} pax
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------
// BOOKINGS TAB
// -----------------------------------------------------------------------------
function BookingsTab({ bookings, spaces, refresh, canManageEvents }: { bookings: EventBooking[], spaces: EventSpace[], refresh: () => void, canManageEvents: boolean }) {
  const { format } = useCurrency();
  const [showModal, setShowModal] = useState(false);
  const [editingBooking, setEditingBooking] = useState<EventBooking | null>(null);

  const handleOpenNew = () => {
    setEditingBooking(null);
    setShowModal(true);
  };

  return (
    <div className="panel">
      <div className="header-actions">
        <h3>Upcoming Bookings</h3>
        <button className="btn-primary" onClick={handleOpenNew}>
          <Plus size={16} /> New Booking
        </button>
      </div>
      
      <div className="table-responsive">
        <table className="data-table">
          <thead>
            <tr>
              <th>Event Details</th>
              <th>Space</th>
              <th>Date & Time</th>
              <th>Status</th>
              <th>Payment</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {bookings.map(b => (
              <tr key={b.id}>
                <td>
                  <div style={{ fontWeight: 600 }}>{b.eventType}</div>
                  <div style={{ fontSize: '0.85rem', color: 'hsl(215, 20%, 65%)' }}>{b.guestName} ({b.attendeesCount} pax)</div>
                </td>
                <td>{b.space?.name || 'Unknown Space'}</td>
                <td>
                  <div>{new Date(b.startTime).toLocaleDateString()}</div>
                  <div style={{ fontSize: '0.85rem', color: 'hsl(215, 20%, 65%)' }}>
                    {new Date(b.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} - 
                    {new Date(b.endTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </td>
                <td>
                  <span className={`status-badge ${b.status.toLowerCase()}`}>{b.status}</span>
                </td>
                <td>
                  <div style={{ fontWeight: 600 }}>{format(Number(b.totalAmount))}</div>
                  <div style={{ fontSize: '0.85rem', color: Number(b.amountPaid) >= Number(b.totalAmount) ? 'hsl(142, 70%, 45%)' : 'hsl(35, 90%, 50%)' }}>
                    Paid: {format(Number(b.amountPaid))}
                  </div>
                </td>
                <td>
                  <button className="btn-secondary" onClick={() => { setEditingBooking(b); setShowModal(true); }}>
                    {canManageEvents ? 'Edit' : 'View'}
                  </button>
                </td>
              </tr>
            ))}
            {bookings.length === 0 && (
              <tr>
                <td colSpan={6} style={{ textAlign: 'center', padding: '2rem', color: 'hsl(215, 20%, 65%)' }}>No event bookings found.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {showModal && (
        <BookingModal 
          booking={editingBooking} 
          spaces={spaces} 
          canManageEvents={canManageEvents}
          onClose={() => setShowModal(false)} 
          onSave={() => { setShowModal(false); refresh(); }} 
        />
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------
// SPACES TAB
// -----------------------------------------------------------------------------
function SpacesTab({ spaces, refresh, canManageEvents }: { spaces: EventSpace[], refresh: () => void, canManageEvents: boolean }) {
  const { format } = useCurrency();
  const [showModal, setShowModal] = useState(false);
  const [editingSpace, setEditingSpace] = useState<EventSpace | null>(null);

  const handleOpenNew = () => {
    setEditingSpace(null);
    setShowModal(true);
  };

  return (
    <div className="panel">
      <div className="header-actions">
        <h3>Event Spaces</h3>
        {canManageEvents && (
          <button className="btn-primary" onClick={handleOpenNew}>
            <Plus size={16} /> Add Space
          </button>
        )}
      </div>
      
      <div className="table-responsive">
        <table className="data-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Capacity</th>
              <th>Hourly Rate</th>
              <th>Daily Rate</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {spaces.map(s => (
              <tr key={s.id}>
                <td style={{ fontWeight: 600 }}>{s.name}</td>
                <td>{s.capacity} pax</td>
                <td>{format(Number(s.pricePerHour))} / hr</td>
                <td>{format(Number(s.pricePerDay))} / day</td>
                <td>
                  <span className={`status-badge ${s.isActive ? 'confirmed' : 'cancelled'}`}>
                    {s.isActive ? 'Active' : 'Inactive'}
                  </span>
                </td>
                <td>
                  <button className="btn-secondary" onClick={() => { setEditingSpace(s); setShowModal(true); }}>
                    {canManageEvents ? 'Edit' : 'View'}
                  </button>
                </td>
              </tr>
            ))}
            {spaces.length === 0 && (
              <tr>
                <td colSpan={6} style={{ textAlign: 'center', padding: '2rem', color: 'hsl(215, 20%, 65%)' }}>No event spaces configured.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {showModal && (
        <SpaceModal 
          space={editingSpace} 
          canManageEvents={canManageEvents}
          onClose={() => setShowModal(false)} 
          onSave={() => { setShowModal(false); refresh(); }} 
        />
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------
// MODALS
// -----------------------------------------------------------------------------

function BookingModal({ booking, spaces, onClose, onSave, canManageEvents }: any) {
  const { format, currency } = useCurrency();

  const [spaceId, setSpaceId] = useState(booking?.spaceId || (spaces[0]?.id || ''));
  const [guestName, setGuestName] = useState(booking?.guestName || '');
  const [guestPhone, setGuestPhone] = useState(booking?.guestPhone || '');
  const [guestEmail, setGuestEmail] = useState(booking?.guestEmail || '');
  const [eventType, setEventType] = useState(booking?.eventType || '');
  const [attendeesCount, setAttendeesCount] = useState(booking?.attendeesCount || 10);
  
  // Basic date-time formatting for input type="datetime-local"
  const formatForInput = (dateString?: string) => {
    if (!dateString) return new Date().toISOString().slice(0, 16);
    return new Date(dateString).toISOString().slice(0, 16);
  };
  
  const [startTime, setStartTime] = useState(formatForInput(booking?.startTime));
  const [endTime, setEndTime] = useState(formatForInput(booking?.endTime));
  const [status, setStatus] = useState(booking?.status || 'PENDING');
  const [totalAmount, setTotalAmount] = useState(Number(booking?.totalAmount || 0));
  const [amountPaid, setAmountPaid] = useState(Number(booking?.amountPaid || 0));

  const handleDelete = async () => {
    if (!booking) return;
    if (!confirm('Are you sure you want to permanently delete this booking?')) return;
    try {
      const res = await fetch(`${API_URL}/api/v1/events/bookings/${booking.id}`, {
        method: 'DELETE',
        credentials: 'include'
      });
      await db.eventBookings.delete(booking.id).catch(() => {});
      if (res.ok || res.status === 404) {
        onSave();
      } else {
        const errorData = await res.json().catch(() => ({}));
        if (errorData?.message?.includes('not found') || errorData?.statusCode === 404) {
          onSave();
        } else {
          alert(`Failed to delete: ${errorData.message || 'Unknown error'}`);
        }
      }
    } catch (err: any) {
      console.error(err);
      await db.eventBookings.delete(booking.id).catch(() => {});
      onSave();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageEvents && booking) {
      alert('Only Admin, CEO, and Managers can edit or modify existing event bookings.');
      return;
    }
    
    // Safely format ISO dates to include seconds + Z if they are local partials
    let parsedStart = startTime;
    let parsedEnd = endTime;
    if (startTime.length === 16) parsedStart = new Date(startTime).toISOString();
    if (endTime.length === 16) parsedEnd = new Date(endTime).toISOString();

    const payload = {
      spaceId, guestName, guestPhone, guestEmail, eventType,
      attendeesCount: Number(attendeesCount),
      startTime: parsedStart, endTime: parsedEnd, status,
      totalAmount: Number(totalAmount),
      amountPaid: Number(amountPaid)
    };

    const url = booking ? `${API_URL}/api/v1/events/bookings/${booking.id}` : `${API_URL}/api/v1/events/bookings`;
    const method = booking ? 'PUT' : 'POST';

    try {
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        credentials: 'include'
      });
      if (res.ok) {
        const resData = await res.json().catch(() => null);
        const saved = resData?.data || resData;
        if (saved && saved.id) {
          await db.eventBookings.put(saved).catch(() => {});
        }
        onSave();
      } else {
        const errorData = await res.json().catch(() => ({}));
        const errorMsg = errorData.message ? (Array.isArray(errorData.message) ? errorData.message.join(', ') : errorData.message) : 'Failed to save booking';
        alert(`Failed: ${errorMsg}`);
      }
    } catch (err: any) {
      console.error(err);
      alert(`Error saving booking: ${err.message || 'Network error'}`);
    }
  };

  const isReadOnly = booking && !canManageEvents;

  return (
    <div className="modal-overlay">
      <div className="modal-content" style={{ maxWidth: '600px' }}>
        <div className="modal-header">
          <h3>{booking ? (canManageEvents ? 'Edit Booking' : 'View Booking Details') : 'New Event Booking'}</h3>
        </div>
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', flexGrow: 1, minHeight: 0 }}>
          <div className="modal-body">
            <div className="form-grid">
              <div className="form-group full">
                <label>Event Space</label>
                <select className="form-select" value={spaceId} onChange={e => setSpaceId(e.target.value)} required disabled={isReadOnly}>
                  {spaces.map((s: any) => <option key={s.id} value={s.id}>{s.name} - {format(Number(s.pricePerHour))}/hr</option>)}
                </select>
              </div>
              
              <div className="form-group">
                <label>Guest/Organizer Name</label>
                <input className="form-input" value={guestName} onChange={e => setGuestName(e.target.value)} required disabled={isReadOnly} />
              </div>
              <div className="form-group">
                <label>Phone</label>
                <input className="form-input" value={guestPhone} onChange={e => setGuestPhone(e.target.value)} required disabled={isReadOnly} />
              </div>
              <div className="form-group">
                <label>Event Type</label>
                <input className="form-input" placeholder="e.g. Wedding, Conference" value={eventType} onChange={e => setEventType(e.target.value)} required disabled={isReadOnly} />
              </div>
              <div className="form-group">
                <label>Attendees</label>
                <input className="form-input" type="number" value={attendeesCount} onChange={e => setAttendeesCount(Number(e.target.value))} disabled={isReadOnly} />
              </div>
              
              <div className="form-group">
                <label>Start Time</label>
                <input className="form-input" type="datetime-local" value={startTime} onChange={e => setStartTime(e.target.value)} required disabled={isReadOnly} />
              </div>
              <div className="form-group">
                <label>End Time</label>
                <input className="form-input" type="datetime-local" value={endTime} onChange={e => setEndTime(e.target.value)} required disabled={isReadOnly} />
              </div>
              
              <div className="form-group">
                <label>Status</label>
                <select className="form-select" value={status} onChange={e => setStatus(e.target.value)} disabled={isReadOnly}>
                  <option value="PENDING">Pending</option>
                  <option value="CONFIRMED">Confirmed</option>
                  <option value="COMPLETED">Completed</option>
                  <option value="CANCELLED">Cancelled</option>
                </select>
              </div>
              <div className="form-group">
                <label>Total Amount ({currency})</label>
                <input className="form-input" type="number" step="0.01" value={totalAmount} onChange={e => setTotalAmount(Number(e.target.value))} required disabled={isReadOnly} />
              </div>
              <div className="form-group">
                <label>Amount Paid ({currency})</label>
                <input className="form-input" type="number" step="0.01" value={amountPaid} onChange={e => setAmountPaid(Number(e.target.value))} disabled={isReadOnly} />
              </div>
            </div>
          </div>
          <div className="modal-footer" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              {booking && canManageEvents && (
                <button type="button" className="btn-danger" onClick={handleDelete} style={{ background: '#ef4444', color: 'white', padding: '0.5rem 1rem', borderRadius: '6px', border: 'none', cursor: 'pointer', fontWeight: 500 }}>
                  Delete Booking
                </button>
              )}
            </div>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button type="button" className="btn-secondary" onClick={onClose}>
                {isReadOnly ? 'Close' : 'Cancel'}
              </button>
              {!isReadOnly && (
                <button type="submit" className="btn-primary">Save Booking</button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

function SpaceModal({ space, onClose, onSave, canManageEvents }: any) {
  const { currency } = useCurrency();
  const [name, setName] = useState(space?.name || '');
  const [capacity, setCapacity] = useState(space?.capacity || 50);
  const [pricePerHour, setPricePerHour] = useState(Number(space?.pricePerHour || 100));
  const [pricePerDay, setPricePerDay] = useState(Number(space?.pricePerDay || 800));
  const [isActive, setIsActive] = useState(space ? space.isActive : true);
  const [spaceImage, setSpaceImage] = useState<string>('');
  const [isUploadingImg, setIsUploadingImg] = useState(false);

  const isReadOnly = !canManageEvents;

  useEffect(() => {
    fetch('/api/cms', { cache: 'no-store' })
      .then(r => r.json())
      .then(json => {
        if (json.success && json.data?.events?.spaceImages) {
          const map = json.data.events.spaceImages;
          const existing = (space?.id && map[space.id]) || (space?.name && map[space.name]) || '';
          setSpaceImage(existing);
        }
      })
      .catch(() => {});
  }, [space]);

  const handleImageFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingImg(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (res.ok && data.success && data.url) {
        setSpaceImage(data.url);
      } else {
        alert(data.error || 'Failed to upload image');
      }
    } catch (err) {
      alert('Network error uploading image');
    } finally {
      setIsUploadingImg(false);
    }
  };

  const saveImageToCms = async (imgVal: string, spaceName: string, spaceId?: string) => {
    try {
      const cmsRes = await fetch('/api/cms', { cache: 'no-store' });
      const cmsJson = await cmsRes.json();
      const currentContent = cmsJson?.data || {};
      const currentEvents = currentContent.events || {};
      const currentSpaceImages = { ...(currentEvents.spaceImages || {}) };
      if (spaceName) currentSpaceImages[spaceName] = imgVal;
      if (spaceId) currentSpaceImages[spaceId] = imgVal;
      await fetch('/api/cms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: {
            ...currentContent,
            events: {
              ...currentEvents,
              spaceImages: currentSpaceImages,
            },
          },
          propertyId: cmsJson?.propertyId,
        }),
      });
    } catch (e) {
      console.error('Failed to sync event image to CMS:', e);
    }
  };

  const handleDelete = async () => {
    if (!space) return;
    if (!confirm('Are you sure you want to permanently delete this event space?')) return;
    try {
      const res = await fetch(`/api/v1/events/spaces/${space.id}`, {
        method: 'DELETE',
        credentials: 'include'
      });
      await db.eventSpaces.delete(space.id).catch(() => {});
      if (res.ok || res.status === 404) {
        onSave();
      } else {
        const errorData = await res.json().catch(() => ({}));
        if (errorData?.message?.includes('not found') || errorData?.statusCode === 404) {
          onSave();
        } else {
          alert(`Failed to delete: ${errorData.message || 'Unknown error'}`);
        }
      }
    } catch (err: any) {
      console.error(err);
      await db.eventSpaces.delete(space.id).catch(() => {});
      onSave();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) {
      alert('Only Admin, CEO, and Managers can edit or create event spaces.');
      return;
    }
    const payload = { name, capacity: Number(capacity), pricePerHour: Number(pricePerHour), pricePerDay: Number(pricePerDay), isActive };

    const url = space ? `/api/v1/events/spaces/${space.id}` : `/api/v1/events/spaces`;
    const method = space ? 'PUT' : 'POST';

    try {
      const newSpace = {
          id: space ? space.id : 'temp_' + Date.now(),
          ...payload,
          createdAt: space ? space.createdAt : new Date().toISOString(),
          updatedAt: new Date().toISOString()
      };
      await db.eventSpaces.put(newSpace as any);

      await db.syncQueue.add({
        url,
        method,
        payload,
        createdAt: Date.now(),
        status: 'PENDING',
        retryCount: 0
      });
      if (navigator.onLine) syncOfflineMutations();

      if (spaceImage !== '') {
        await saveImageToCms(spaceImage, name, space?.id);
      }

      onSave();
    } catch (err) {
      console.error(err);
      alert('Error saving space');
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-content">
        <div className="modal-header">
          <h3>{space ? (canManageEvents ? 'Edit Space & Picture' : 'View Event Space') : 'New Event Space'}</h3>
        </div>
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', flexGrow: 1, minHeight: 0 }}>
          <div className="modal-body">
            <div className="form-grid">
              <div className="form-group full">
                <label>Space Name</label>
                <input className="form-input" value={name} onChange={e => setName(e.target.value)} required disabled={isReadOnly} />
              </div>
              <div className="form-group">
                <label>Capacity</label>
                <input className="form-input" type="number" value={capacity} onChange={e => setCapacity(Number(e.target.value))} required disabled={isReadOnly} />
              </div>
              <div className="form-group">
                <label>Status</label>
                <select className="form-select" value={isActive ? 'true' : 'false'} onChange={e => setIsActive(e.target.value === 'true')} disabled={isReadOnly}>
                  <option value="true">Active</option>
                  <option value="false">Inactive</option>
                </select>
              </div>
              <div className="form-group">
                <label>Hourly Rate ({currency})</label>
                <input className="form-input" type="number" step="0.01" value={pricePerHour} onChange={e => setPricePerHour(Number(e.target.value))} required disabled={isReadOnly} />
              </div>
              <div className="form-group">
                <label>Daily Rate ({currency})</label>
                <input className="form-input" type="number" step="0.01" value={pricePerDay} onChange={e => setPricePerDay(Number(e.target.value))} required disabled={isReadOnly} />
              </div>

              {!isReadOnly && (
                <div className="form-group full" style={{ marginTop: '8px', padding: '12px', background: 'rgba(15, 23, 42, 0.6)', borderRadius: '8px', border: '1px solid rgba(148, 163, 184, 0.2)' }}>
                  <label style={{ display: 'block', marginBottom: '8px', fontWeight: 600 }}>Event Picture on Website</label>
                  {spaceImage && spaceImage !== 'NONE' ? (
                    <div style={{ marginBottom: '10px', position: 'relative', height: '120px', borderRadius: '8px', overflow: 'hidden', border: '1px solid #334155' }}>
                      <img src={spaceImage} alt={name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    </div>
                  ) : spaceImage === 'NONE' ? (
                    <div style={{ marginBottom: '10px', padding: '12px', borderRadius: '6px', background: 'rgba(239, 68, 68, 0.15)', color: '#f87171', fontSize: '12px', fontWeight: 600 }}>
                      Picture Removed (No image will be shown on the website for this event)
                    </div>
                  ) : (
                    <div style={{ marginBottom: '10px', fontSize: '12px', color: '#94a3b8' }}>
                      Using default event picture. Upload a new picture or click Remove Picture below.
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                    <label style={{ background: '#3b82f6', color: 'white', padding: '6px 12px', borderRadius: '6px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>
                      {isUploadingImg ? 'Uploading...' : 'Change / Upload Picture'}
                      <input type="file" accept="image/*" onChange={handleImageFileUpload} style={{ display: 'none' }} disabled={isUploadingImg} />
                    </label>
                    <button
                      type="button"
                      onClick={() => setSpaceImage('NONE')}
                      style={{ background: 'rgba(239, 68, 68, 0.2)', color: '#f87171', border: '1px solid rgba(239, 68, 68, 0.4)', padding: '6px 12px', borderRadius: '6px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                    >
                      Remove Picture
                    </button>
                    {spaceImage && (
                      <button
                        type="button"
                        onClick={async () => {
                          setSpaceImage('');
                          await saveImageToCms('', name, space?.id);
                        }}
                        style={{ background: 'transparent', color: '#94a3b8', border: '1px solid #475569', padding: '6px 12px', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}
                      >
                        Reset Default
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
          
          <div className="modal-footer" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              {space && canManageEvents && (
                <button type="button" className="btn-danger" onClick={handleDelete} style={{ background: '#ef4444', color: 'white', padding: '0.5rem 1rem', borderRadius: '6px', border: 'none', cursor: 'pointer', fontWeight: 500 }}>
                  Delete Space
                </button>
              )}
            </div>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button type="button" className="btn-secondary" onClick={onClose}>
                {isReadOnly ? 'Close' : 'Cancel'}
              </button>
              {!isReadOnly && (
                <button type="submit" className="btn-primary">Save Space</button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

