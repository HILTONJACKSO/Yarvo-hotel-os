'use client';

import React, { useState, useEffect } from 'react';
import {
  format,
  startOfToday,
  eachDayOfInterval,
  parseISO,
  startOfDay,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  subMonths,
  addMonths,
  subWeeks,
  addWeeks,
} from 'date-fns';
import { Download, Printer, ChevronLeft, ChevronRight } from 'lucide-react';
import { useCurrency } from '@/lib/currency';
import { exportElementToPdf, triggerFullPagePrint } from '@/utils/export';

type FolioLineItem = {
  id: string;
  type: string;
  category: string;
  amount: string | number;
  description?: string;
  createdAt?: string;
};

type Reservation = {
  id: string;
  confirmationCode?: string;
  checkInDate: string;
  checkOutDate: string;
  status: string;
  totalAmount?: string | number;
  specialRequests?: string | null;
  guest: { firstName: string; lastName: string };
  roomType?: { name: string; baseRateUsd?: string | number };
  folio: { status?: string; balance: string | number; lineItems?: FolioLineItem[] } | null;
};

type Room = {
  id: string;
  number: string;
  roomType: { name: string; baseRateUsd?: string | number };
  reservations: Reservation[];
};

type SummaryCategoryKey =
  | 'CASH'
  | 'POS'
  | 'EXPEDIA'
  | 'ADVANCE'
  | 'TRANSFER'
  | 'MOBILE_MONEY'
  | 'PENDING';

const SUMMARY_ROWS: Array<{
  key: SummaryCategoryKey;
  label: string;
  rowStyle?: 'yellow' | 'red';
}> = [
  { key: 'CASH', label: 'CASH' },
  { key: 'POS', label: 'PAID BY POS' },
  { key: 'EXPEDIA', label: 'PAID BY Expedia' },
  { key: 'ADVANCE', label: 'Advance Payment' },
  { key: 'TRANSFER', label: 'Paid by Transfer' },
  { key: 'MOBILE_MONEY', label: 'PAID BY Mobile Money', rowStyle: 'yellow' },
  { key: 'PENDING', label: 'PENDING', rowStyle: 'red' },
];

function classifyReservationFinancials(res: Reservation, fallbackRoomRate = 0): Record<SummaryCategoryKey, number> {
  const breakdown: Record<SummaryCategoryKey, number> = {
    CASH: 0,
    POS: 0,
    EXPEDIA: 0,
    ADVANCE: 0,
    TRANSFER: 0,
    MOBILE_MONEY: 0,
    PENDING: 0,
  };

  if (!res || res.status === 'CANCELLED' || res.status === 'NO_SHOW') {
    return breakdown;
  }

  const checkIn = startOfDay(parseISO(res.checkInDate));
  const checkOut = startOfDay(parseISO(res.checkOutDate));
  const nights = Math.max(1, Math.round((checkOut.getTime() - checkIn.getTime()) / (1000 * 60 * 60 * 24)));
  const rate = Number(res.roomType?.baseRateUsd || fallbackRoomRate || 0);
  const bookingTotal = Number(res.totalAmount || 0) > 0 ? Number(res.totalAmount) : nights * rate;

  const lineItems = res.folio?.lineItems || [];
  const paymentItems = lineItems.filter((li) => li.type === 'PAYMENT');
  let totalPaidOnFolio = 0;

  for (const p of paymentItems) {
    const amt = Math.abs(Number(p.amount || 0));
    if (amt <= 0) continue;
    totalPaidOnFolio += amt;
    const cat = (p.category || '').toUpperCase().replace(/^PAYMENT_/, '');
    const desc = (p.description || '').toLowerCase();

    if (desc.includes('expedia') || cat.includes('EXPEDIA')) {
      breakdown.EXPEDIA += amt;
    } else if (desc.includes('advance') || desc.includes('deposit') || cat.includes('ADVANCE')) {
      breakdown.ADVANCE += amt;
    } else if (
      cat === 'MOBILE' ||
      cat === 'MOBILE_MONEY' ||
      cat === 'MOMO' ||
      cat.includes('ORANGE') ||
      cat.includes('MTN') ||
      desc.includes('momo') ||
      desc.includes('mobile money')
    ) {
      breakdown.MOBILE_MONEY += amt;
    } else if (
      cat === 'BANK' ||
      cat === 'BANK_TRANSFER' ||
      cat === 'TRANSFER' ||
      desc.includes('transfer') ||
      desc.includes('ecobank') ||
      desc.includes('bank')
    ) {
      breakdown.TRANSFER += amt;
    } else if (cat === 'CARD' || cat === 'POS' || cat === 'CREDIT_CARD' || cat === 'DEBIT_CARD') {
      breakdown.POS += amt;
    } else {
      breakdown.CASH += amt;
    }
  }

  // If no folio payments exist yet, check specialRequests for recorded advance/pre-payments
  let prePaidFromNotes = 0;
  if (totalPaidOnFolio === 0 && res.specialRequests) {
    const notes = res.specialRequests;
    const lower = notes.toLowerCase();
    const paidMatch =
      notes.match(/(?:paid|deposit(?:\s+of)?)\s*\$?\s*(\d+(?:\.\d{1,2})?)/i) ||
      notes.match(/\$(\d+(?:\.\d{1,2})?)\s*(?:us|usd)?\s*(?:via|paid|deposit)/i);

    if (paidMatch && paidMatch[1]) {
      const parsedPaid = parseFloat(paidMatch[1]);
      if (!isNaN(parsedPaid) && parsedPaid > 0) {
        prePaidFromNotes = Math.min(bookingTotal > 0 ? bookingTotal : parsedPaid, parsedPaid);
        if (
          lower.includes('momo') ||
          lower.includes('mobile money') ||
          lower.includes('orange') ||
          lower.includes('lonestar') ||
          lower.includes('mtn')
        ) {
          breakdown.MOBILE_MONEY += prePaidFromNotes;
        } else if (
          lower.includes('ecobank') ||
          lower.includes('transfer') ||
          lower.includes('bank') ||
          lower.includes('wire')
        ) {
          breakdown.TRANSFER += prePaidFromNotes;
        } else if (lower.includes('expedia')) {
          breakdown.EXPEDIA += prePaidFromNotes;
        } else if (lower.includes('pos') || lower.includes('card') || lower.includes('visa')) {
          breakdown.POS += prePaidFromNotes;
        } else if (lower.includes('deposit') || lower.includes('advance')) {
          breakdown.ADVANCE += prePaidFromNotes;
        } else if (lower.includes('cash')) {
          breakdown.CASH += prePaidFromNotes;
        } else {
          breakdown.ADVANCE += prePaidFromNotes;
        }
      }
    }
  }

  // Determine pending balance vs settled legacy folios
  if (res.folio) {
    const folioBalance = Number(res.folio.balance || 0);
    if (res.folio.status === 'CLOSED' && folioBalance <= 0) {
      if (totalPaidOnFolio === 0 && prePaidFromNotes === 0 && bookingTotal > 0) {
        breakdown.CASH += bookingTotal;
      }
    } else if (folioBalance > 0) {
      breakdown.PENDING += folioBalance;
    } else if (totalPaidOnFolio === 0 && prePaidFromNotes < bookingTotal) {
      breakdown.PENDING += Math.max(0, bookingTotal - prePaidFromNotes);
    }
  } else {
    // Confirmed / Pending booking without a folio yet
    const remaining = Math.max(0, bookingTotal - prePaidFromNotes);
    breakdown.PENDING += remaining;
  }

  return breakdown;
}

export function RoomCalendar() {
  const { format: formatCurrency } = useCurrency();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);

  const today = startOfToday();
  const [viewMode, setViewMode] = useState<'MONTH' | 'WEEK'>('MONTH');
  const [baseDate, setBaseDate] = useState(today);

  let startDate = today;
  let endDate = today;

  if (viewMode === 'MONTH') {
    startDate = startOfMonth(baseDate);
    endDate = endOfMonth(baseDate);
  } else if (viewMode === 'WEEK') {
    startDate = startOfWeek(baseDate, { weekStartsOn: 1 });
    endDate = endOfWeek(baseDate, { weekStartsOn: 1 });
  }

  const days = eachDayOfInterval({ start: startDate, end: endDate });

  useEffect(() => {
    fetchRooms();
  }, [startDate.getTime(), endDate.getTime()]);

  const navigatePrev = () => {
    if (viewMode === 'MONTH') setBaseDate(subMonths(baseDate, 1));
    else setBaseDate(subWeeks(baseDate, 1));
  };

  const navigateNext = () => {
    if (viewMode === 'MONTH') setBaseDate(addMonths(baseDate, 1));
    else setBaseDate(addWeeks(baseDate, 1));
  };

  const handlePrint = () => {
    triggerFullPagePrint();
  };

  const handleDownloadPdf = async () => {
    const el = document.querySelector('.calendar-container') as HTMLElement;
    if (el) {
      await exportElementToPdf(el, `Booking-Sheet-${format(startDate, 'yyyy-MM-dd')}-to-${format(endDate, 'yyyy-MM-dd')}`);
    }
  };

  const fetchRooms = async () => {
    setLoading(true);
    try {
      const startStr = startDate.toISOString();
      const endStr = endDate.toISOString();

      const [roomsRes, reservationsRes] = await Promise.all([
        fetch(`/api/v1/rooms/calendar?start=${startStr}&end=${endStr}`, { credentials: 'include' }),
        fetch(`/api/v1/reservations?limit=1000`, { credentials: 'include' }),
      ]);

      const roomsJson = await roomsRes.json();
      const resJson = await reservationsRes.json();

      if (roomsRes.ok) {
        const fetchedRooms = roomsJson.data || [];

        if (reservationsRes.ok) {
          const allReservations = Array.isArray(resJson?.data?.data)
            ? resJson.data.data
            : Array.isArray(resJson?.data)
              ? resJson.data
              : [];
          const roomMap = new Map<string, any>(fetchedRooms.map((rm: any) => [rm.id, rm]));
          const unassigned: any[] = [];

          for (const r of allReservations) {
            if (!r || r.status === 'CANCELLED' || r.status === 'NO_SHOW') continue;
            const targetRoomId = r.room?.id || r.roomId;
            if (targetRoomId && roomMap.has(targetRoomId)) {
              const rm = roomMap.get(targetRoomId);
              if (!Array.isArray(rm.reservations)) rm.reservations = [];
              const existingIdx = rm.reservations.findIndex((existing: any) => existing.id === r.id);
              if (existingIdx === -1) {
                rm.reservations.push(r);
              } else {
                rm.reservations[existingIdx] = { ...rm.reservations[existingIdx], ...r };
              }
            } else {
              unassigned.push(r);
            }
          }

          if (unassigned.length > 0) {
            fetchedRooms.unshift({
              id: 'unassigned',
              number: 'Unassigned',
              roomType: { name: 'Hold / Pending' },
              reservations: unassigned,
            });
          }
        }

        setRooms(fetchedRooms);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  // Compute per-day and period totals for the bottom financial summary rows
  const periodStartDay = startOfDay(startDate);
  const periodEndDay = startOfDay(endDate);

  const dailyCategorySums: Array<Record<SummaryCategoryKey, number>> = days.map(() => ({
    CASH: 0,
    POS: 0,
    EXPEDIA: 0,
    ADVANCE: 0,
    TRANSFER: 0,
    MOBILE_MONEY: 0,
    PENDING: 0,
  }));

  const categoryTotals: Record<SummaryCategoryKey, number> = {
    CASH: 0,
    POS: 0,
    EXPEDIA: 0,
    ADVANCE: 0,
    TRANSFER: 0,
    MOBILE_MONEY: 0,
    PENDING: 0,
  };

  const roomTotalsMap = new Map<string, number>();
  const processedResIds = new Set<string>();

  for (const room of rooms) {
    let roomPeriodTotal = 0;
    const fallbackRate = Number(room.roomType?.baseRateUsd || 0);

    for (const res of room.reservations || []) {
      if (!res || res.status === 'CANCELLED' || res.status === 'NO_SHOW') continue;
      const checkIn = startOfDay(parseISO(res.checkInDate));
      const checkOut = startOfDay(parseISO(res.checkOutDate));

      if (checkOut <= periodStartDay || checkIn > periodEndDay) continue;

      const fin = classifyReservationFinancials(res, fallbackRate);
      const resTotal =
        fin.CASH +
        fin.POS +
        fin.EXPEDIA +
        fin.ADVANCE +
        fin.TRANSFER +
        fin.MOBILE_MONEY +
        fin.PENDING;

      roomPeriodTotal += resTotal;

      if (!processedResIds.has(res.id)) {
        processedResIds.add(res.id);

        const anchorDayIndex = days.findIndex((d) => {
          const cd = startOfDay(d);
          return cd >= checkIn && cd < checkOut;
        });

        (Object.keys(fin) as SummaryCategoryKey[]).forEach((k) => {
          categoryTotals[k] += fin[k];
          if (anchorDayIndex !== -1) {
            dailyCategorySums[anchorDayIndex][k] += fin[k];
          }
        });
      }
    }

    roomTotalsMap.set(room.id, roomPeriodTotal);
  }

  const grandTotal =
    categoryTotals.CASH +
    categoryTotals.POS +
    categoryTotals.EXPEDIA +
    categoryTotals.ADVANCE +
    categoryTotals.TRANSFER +
    categoryTotals.MOBILE_MONEY +
    categoryTotals.PENDING;

  const dailyGrandTotals = days.map((_, idx) => {
    const dSum = dailyCategorySums[idx];
    return (
      dSum.CASH +
      dSum.POS +
      dSum.EXPEDIA +
      dSum.ADVANCE +
      dSum.TRANSFER +
      dSum.MOBILE_MONEY +
      dSum.PENDING
    );
  });

  const exportCSV = () => {
    let csv = 'Room,Type,Guest,Check In,Check Out,Status,Total Amount,Pending Balance\n';
    rooms.forEach((room) => {
      room.reservations.forEach((res) => {
        const fin = classifyReservationFinancials(res, Number(room.roomType?.baseRateUsd || 0));
        const total =
          fin.CASH + fin.POS + fin.EXPEDIA + fin.ADVANCE + fin.TRANSFER + fin.MOBILE_MONEY + fin.PENDING;
        csv += `"${room.number}","${room.roomType.name}","${res.guest.firstName} ${res.guest.lastName}","${res.checkInDate}","${res.checkOutDate}","${res.status}","${total.toFixed(2)}","${fin.PENDING.toFixed(2)}"\n`;
      });
    });
    csv += '\nSummary Category,Amount\n';
    SUMMARY_ROWS.forEach((r) => {
      csv += `"${r.label}","${categoryTotals[r.key].toFixed(2)}"\n`;
    });
    csv += `"TOTAL","${grandTotal.toFixed(2)}"\n`;

    const blob = new Blob([csv], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.setAttribute('hidden', '');
    a.setAttribute('href', url);
    a.setAttribute('download', `booking-sheet-${format(startDate, 'yyyy-MM-dd')}.csv`);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const [tooltip, setTooltip] = useState<{
    visible: boolean;
    x: number;
    y: number;
    data: Reservation | null;
    room: string;
  }>({ visible: false, x: 0, y: 0, data: null, room: '' });

  const handleMouseEnter = (e: React.MouseEvent, res: Reservation, roomNum: string) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setTooltip({
      visible: true,
      x: rect.left + window.scrollX + rect.width / 2,
      y: rect.top + window.scrollY - 10,
      data: res,
      room: roomNum,
    });
  };

  const handleMouseLeave = () => {
    setTooltip((prev) => ({ ...prev, visible: false }));
  };

  if (loading) return <div className="loading-state">Loading calendar...</div>;

  return (
    <div className="calendar-container">
      <div className="calendar-header-actions print-hide" style={{ flexWrap: 'wrap', gap: '12px' }}>
        <div className="flex items-center gap-4">
          <h3 style={{ color: 'white', margin: 0, fontSize: '1.25rem', fontWeight: 'bold' }}>30 - Day Booking</h3>
          <div className="flex items-center gap-1 bg-slate-800 rounded-lg p-1 border border-slate-700">
            <button
              onClick={() => {
                setViewMode('WEEK');
                setBaseDate(today);
              }}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${viewMode === 'WEEK' ? 'bg-cyan-600 text-white' : 'text-slate-400 hover:text-white'}`}
            >
              This Week
            </button>
            <button
              onClick={() => {
                setViewMode('MONTH');
                setBaseDate(today);
              }}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${viewMode === 'MONTH' ? 'bg-cyan-600 text-white' : 'text-slate-400 hover:text-white'}`}
            >
              This Month
            </button>
          </div>
        </div>
        <div className="flex items-center gap-4 flex-wrap">
          <div className="flex items-center gap-2">
            <button onClick={navigatePrev} className="p-1.5 bg-slate-800 border border-slate-700 rounded-lg hover:bg-slate-700 text-slate-300">
              <ChevronLeft size={16} />
            </button>
            <span style={{ color: 'hsl(215, 20%, 65%)', fontSize: '0.875rem', minWidth: '160px', textAlign: 'center' }}>
              {format(startDate, 'MMM d, yyyy')} - {format(endDate, 'MMM d, yyyy')}
            </span>
            <button onClick={navigateNext} className="p-1.5 bg-slate-800 border border-slate-700 rounded-lg hover:bg-slate-700 text-slate-300">
              <ChevronRight size={16} />
            </button>
          </div>
          <div className="flex items-center gap-2 border-l border-slate-700 pl-4">
            <button
              onClick={handleDownloadPdf}
              className="flex items-center gap-2 px-3 py-1.5 bg-slate-800 border border-slate-700 hover:bg-slate-700 text-cyan-400 text-xs rounded-lg transition-colors font-semibold"
            >
              <Download size={14} /> PDF
            </button>
            <button
              onClick={exportCSV}
              className="flex items-center gap-2 px-3 py-1.5 bg-slate-800 border border-slate-700 hover:bg-slate-700 text-slate-200 text-xs rounded-lg transition-colors"
            >
              <Download size={14} /> CSV
            </button>
            <button
              onClick={handlePrint}
              className="flex items-center gap-2 px-3 py-1.5 bg-slate-800 border border-slate-700 hover:bg-slate-700 text-slate-200 text-xs rounded-lg transition-colors"
            >
              <Printer size={14} /> Print
            </button>
          </div>
        </div>
      </div>

      <div className="calendar-scroll-area">
        <div
          className="calendar-grid"
          style={{
            gridTemplateColumns: `165px repeat(${days.length}, minmax(76px, 1fr)) 115px`,
          }}
        >
          {/* Header Row */}
          <div className="grid-cell header-cell sticky-col">Room</div>
          {days.map((d, i) => (
            <div key={i} className={`grid-cell header-cell ${d.getTime() === today.getTime() ? 'today-col' : ''}`}>
              <div className="day-name">{format(d, 'EEE')}</div>
              <div className="day-num">{format(d, 'd')}</div>
            </div>
          ))}
          <div className="grid-cell header-cell total-header-cell">Total</div>

          {/* Room Rows */}
          {rooms.map((room) => {
            const roomTotal = roomTotalsMap.get(room.id) || 0;
            return (
              <React.Fragment key={room.id}>
                <div className="grid-cell room-cell sticky-col">
                  <span className="room-num">{room.number}</span>
                  <span className="room-type">{room.roomType.name}</span>
                </div>

                {days.map((d, i) => {
                  const currentDay = startOfDay(d);
                  const res = room.reservations.find((r) => {
                    const checkIn = startOfDay(parseISO(r.checkInDate));
                    const checkOut = startOfDay(parseISO(r.checkOutDate));
                    return currentDay >= checkIn && currentDay < checkOut;
                  });

                  return (
                    <div key={i} className={`grid-cell day-cell ${d.getTime() === today.getTime() ? 'today-col' : ''}`}>
                      {res && (
                        <div
                          className={`res-block status-${res.status.toLowerCase()}`}
                          onMouseEnter={(e) => handleMouseEnter(e, res, room.number)}
                          onMouseLeave={handleMouseLeave}
                        >
                          {(currentDay.getTime() === startOfDay(parseISO(res.checkInDate)).getTime() || i === 0) && (
                            <span className="res-name">
                              {res.guest?.firstName ? `${res.guest.firstName} ${res.guest.lastName}` : res.guest?.lastName}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}

                <div className="grid-cell total-col-cell">
                  {roomTotal > 0 ? formatCurrency(roomTotal) : formatCurrency(0)}
                </div>
              </React.Fragment>
            );
          })}

          {/* Separator Row before Financial Calculation Rows */}
          <div
            style={{
              gridColumn: `1 / span ${days.length + 2}`,
              height: '10px',
              background: 'hsl(222, 35%, 8%)',
              borderBottom: '2px solid hsl(217, 20%, 24%)',
            }}
          />

          {/* Bottom Financial / Payment & Pending Invoice Summary Rows */}
          {SUMMARY_ROWS.map((row) => {
            const isYellow = row.rowStyle === 'yellow';
            const isRed = row.rowStyle === 'red';
            const rowTotalVal = categoryTotals[row.key];

            return (
              <React.Fragment key={row.key}>
                <div
                  className={`grid-cell sticky-col summary-label-cell ${isYellow ? 'summary-yellow-label' : isRed ? 'summary-red-label' : ''}`}
                >
                  {row.label}
                </div>

                {days.map((_, idx) => {
                  const dayVal = dailyCategorySums[idx][row.key];
                  return (
                    <div
                      key={idx}
                      className={`grid-cell summary-day-cell ${isYellow ? 'summary-yellow-cell' : isRed ? 'summary-red-cell' : ''}`}
                    >
                      {dayVal > 0 ? formatCurrency(dayVal) : ''}
                    </div>
                  );
                })}

                <div
                  className={`grid-cell total-col-cell summary-total-cell ${isYellow ? 'summary-yellow-total' : isRed ? 'summary-red-total' : ''}`}
                >
                  {formatCurrency(rowTotalVal)}
                </div>
              </React.Fragment>
            );
          })}

          {/* Final GRAND TOTAL Row */}
          <React.Fragment>
            <div className="grid-cell sticky-col summary-label-cell grand-total-label">TOTAL</div>
            {days.map((_, idx) => {
              const dTotal = dailyGrandTotals[idx];
              return (
                <div key={idx} className="grid-cell summary-day-cell grand-total-day-cell">
                  {dTotal > 0 ? formatCurrency(dTotal) : ''}
                </div>
              );
            })}
            <div className="grid-cell total-col-cell grand-total-value">{formatCurrency(grandTotal)}</div>
          </React.Fragment>
        </div>
      </div>

      {tooltip.visible && tooltip.data && (
        <div
          className="calendar-tooltip"
          style={{
            left: tooltip.x,
            top: tooltip.y,
            transform: 'translate(-50%, -100%)',
          }}
        >
          <div className="tt-header">
            Room {tooltip.room} {tooltip.data.confirmationCode ? `(${tooltip.data.confirmationCode})` : ''}
          </div>
          <div className="tt-body">
            <div>
              <strong>Guest:</strong> {tooltip.data.guest.firstName} {tooltip.data.guest.lastName}
            </div>
            <div>
              <strong>Status:</strong> {tooltip.data.status.replace('_', ' ')}
            </div>
            <div>
              <strong>In:</strong> {format(parseISO(tooltip.data.checkInDate), 'MMM d, yyyy')}
            </div>
            <div>
              <strong>Out:</strong> {format(parseISO(tooltip.data.checkOutDate), 'MMM d, yyyy')}
            </div>
            {(() => {
              const fin = classifyReservationFinancials(tooltip.data);
              const total =
                fin.CASH + fin.POS + fin.EXPEDIA + fin.ADVANCE + fin.TRANSFER + fin.MOBILE_MONEY + fin.PENDING;
              const paid = total - fin.PENDING;
              return (
                <>
                  <div>
                    <strong>Booking Total:</strong> {formatCurrency(total)}
                  </div>
                  {paid > 0 && (
                    <div style={{ color: '#4ade80' }}>
                      <strong>Paid:</strong> {formatCurrency(paid)}
                    </div>
                  )}
                  <div className="tt-balance" style={{ color: fin.PENDING > 0 ? '#f87171' : '#4ade80' }}>
                    <strong>Pending Balance:</strong> {formatCurrency(fin.PENDING)}
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      <style>{`
        @media print {
          @page { size: A4 landscape; margin: 8mm; }
          .print-hide { display: none !important; }
          .calendar-scroll-area { overflow: visible !important; border: none; }
          .header-cell, .sticky-col { background: #f1f5f9 !important; color: #000 !important; border-color: #cbd5e1 !important; position: static !important; }
          .day-num, .room-num, .res-name, .tt-header { color: #000 !important; }
          .room-type, .tt-body, .tt-balance { color: #475569 !important; }
          .grid-cell { border-color: #cbd5e1 !important; padding: 4px 2px !important; }
          .calendar-grid { min-width: 100% !important; grid-template-columns: 120px repeat(${days.length}, minmax(30px, 1fr)) 90px !important; }
          .res-block { background: #e2e8f0 !important; border: 1px solid #cbd5e1 !important; }
          .status-confirmed { background: #bfdbfe !important; border-color: #3b82f6 !important; }
          .status-checked_in { background: #bbf7d0 !important; border-color: #22c55e !important; }
          .status-checked_out { background: #e2e8f0 !important; border-color: #94a3b8 !important; }
          .res-name { color: #000 !important; font-size: 0.65rem; }
          .summary-yellow-cell, .summary-yellow-label, .summary-yellow-total { background: #fef08a !important; color: #000 !important; }
          .summary-red-cell, .summary-red-label, .summary-red-total { background: #fecaca !important; color: #991b1b !important; }
          .grand-total-label, .grand-total-day-cell, .grand-total-value { background: #e2e8f0 !important; color: #000 !important; font-weight: 800 !important; }
        }
        .calendar-container {
          background: hsl(222, 35%, 7%);
          border: 1px solid hsl(217, 20%, 14%);
          border-radius: 8px;
          padding: 16px;
        }
        .calendar-header-actions {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 16px;
        }
        .calendar-scroll-area {
          overflow-x: auto;
          border: 1px solid hsl(217, 20%, 14%);
          border-radius: 6px;
        }
        .calendar-grid {
          display: grid;
          min-width: max-content;
        }
        .grid-cell {
          padding: 10px 8px;
          border-right: 1px solid hsl(217, 20%, 14%);
          border-bottom: 1px solid hsl(217, 20%, 14%);
          position: relative;
        }
        .header-cell {
          background: hsl(220, 30%, 10%);
          text-align: center;
          font-size: 0.85rem;
          color: hsl(215, 20%, 65%);
          font-weight: 600;
          position: sticky;
          top: 0;
          z-index: 2;
        }
        .total-header-cell {
          background: hsl(222, 35%, 12%);
          color: #facc15;
          font-weight: 700;
          display: flex;
          align-items: center;
          justify-content: flex-end;
          padding-right: 12px;
        }
        .total-col-cell {
          background: hsl(222, 35%, 9%);
          color: #e2e8f0;
          font-weight: 600;
          font-size: 0.82rem;
          display: flex;
          align-items: center;
          justify-content: flex-end;
          padding-right: 12px;
          font-family: monospace;
        }
        .today-col {
          background: hsl(222, 35%, 11%);
        }
        .sticky-col {
          position: sticky;
          left: 0;
          background: hsl(220, 30%, 10%);
          z-index: 3;
          border-right: 2px solid hsl(217, 20%, 18%);
        }
        .header-cell.sticky-col {
          z-index: 4;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .day-name { font-size: 0.72rem; text-transform: uppercase; }
        .day-num { font-size: 1.05rem; color: white; margin-top: 2px; }

        .room-cell {
          display: flex;
          flex-direction: column;
          justify-content: center;
        }
        .room-num { color: white; font-weight: 600; font-size: 0.95rem; }
        .room-type { color: hsl(215, 20%, 55%); font-size: 0.72rem; margin-top: 2px; }

        .day-cell {
          padding: 4px;
        }

        .res-block {
          height: 100%;
          min-height: 38px;
          border-radius: 4px;
          display: flex;
          align-items: center;
          padding: 0 8px;
          cursor: pointer;
          position: relative;
          z-index: 1;
          transition: transform 0.1s, opacity 0.2s;
        }
        .res-block:hover {
          opacity: 0.9;
          transform: scale(1.02);
          z-index: 2;
        }
        .res-name {
          color: white;
          font-size: 0.78rem;
          font-weight: 600;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .status-confirmed { background: hsl(210, 100%, 40%); border: 1px solid hsl(210, 100%, 50%); }
        .status-checked_in { background: hsl(142, 76%, 30%); border: 1px solid hsl(142, 76%, 40%); }
        .status-checked_out { background: hsl(215, 20%, 30%); border: 1px solid hsl(215, 20%, 40%); }

        /* Financial Summary Rows at Bottom of Booking Sheet */
        .summary-label-cell {
          font-size: 0.8rem;
          font-weight: 700;
          color: #f8fafc;
          display: flex;
          align-items: center;
          padding: 8px 12px;
          background: hsl(220, 30%, 11%);
        }
        .summary-day-cell {
          font-size: 0.75rem;
          font-weight: 600;
          color: #cbd5e1;
          display: flex;
          align-items: center;
          justify-content: center;
          font-family: monospace;
          padding: 6px 4px;
          background: hsl(222, 35%, 8%);
        }
        .summary-total-cell {
          font-weight: 700;
          font-size: 0.85rem;
          color: #ffffff;
          background: hsl(220, 30%, 12%);
        }

        /* Yellow Bar for PAID BY Mobile Money (matching Excel sheet) */
        .summary-yellow-label {
          background: rgba(234, 179, 8, 0.28) !important;
          color: #fef08a !important;
          border-top: 1px solid rgba(234, 179, 8, 0.45);
          border-bottom: 1px solid rgba(234, 179, 8, 0.45);
        }
        .summary-yellow-cell {
          background: rgba(234, 179, 8, 0.22) !important;
          color: #fef08a !important;
          border-top: 1px solid rgba(234, 179, 8, 0.4);
          border-bottom: 1px solid rgba(234, 179, 8, 0.4);
        }
        .summary-yellow-total {
          background: rgba(234, 179, 8, 0.32) !important;
          color: #fde047 !important;
          border-top: 1px solid rgba(234, 179, 8, 0.45);
          border-bottom: 1px solid rgba(234, 179, 8, 0.45);
        }

        /* Red Bar for PENDING (matching Excel sheet) */
        .summary-red-label {
          background: rgba(220, 38, 38, 0.32) !important;
          color: #fecaca !important;
          border-top: 1px solid rgba(239, 68, 68, 0.5);
          border-bottom: 1px solid rgba(239, 68, 68, 0.5);
        }
        .summary-red-cell {
          background: rgba(220, 38, 38, 0.26) !important;
          color: #fecaca !important;
          border-top: 1px solid rgba(239, 68, 68, 0.45);
          border-bottom: 1px solid rgba(239, 68, 68, 0.45);
        }
        .summary-red-total {
          background: rgba(220, 38, 38, 0.36) !important;
          color: #fca5a5 !important;
          border-top: 1px solid rgba(239, 68, 68, 0.5);
          border-bottom: 1px solid rgba(239, 68, 68, 0.5);
        }

        /* Grand TOTAL Row */
        .grand-total-label {
          background: hsl(220, 35%, 16%) !important;
          color: #ffffff !important;
          font-size: 0.9rem;
          font-weight: 800;
          border-top: 2px solid hsl(217, 20%, 30%);
        }
        .grand-total-day-cell {
          background: hsl(220, 35%, 14%) !important;
          color: #4ade80 !important;
          font-weight: 700;
          border-top: 2px solid hsl(217, 20%, 30%);
        }
        .grand-total-value {
          background: hsl(220, 35%, 16%) !important;
          color: #4ade80 !important;
          font-size: 0.95rem;
          font-weight: 800;
          border-top: 2px solid hsl(217, 20%, 30%);
        }

        .calendar-tooltip {
          position: absolute;
          background: hsl(222, 35%, 15%);
          border: 1px solid hsl(217, 20%, 25%);
          box-shadow: 0 8px 24px rgba(0,0,0,0.5);
          border-radius: 8px;
          padding: 16px;
          pointer-events: none;
          z-index: 9999;
          min-width: 230px;
        }
        .calendar-tooltip::after {
          content: '';
          position: absolute;
          bottom: -6px;
          left: 50%;
          transform: translateX(-50%) rotate(45deg);
          width: 12px;
          height: 12px;
          background: hsl(222, 35%, 15%);
          border-right: 1px solid hsl(217, 20%, 25%);
          border-bottom: 1px solid hsl(217, 20%, 25%);
        }
        .tt-header {
          color: white;
          font-weight: 700;
          font-size: 0.95rem;
          margin-bottom: 10px;
          border-bottom: 1px solid hsl(217, 20%, 25%);
          padding-bottom: 8px;
        }
        .tt-body {
          display: flex;
          flex-direction: column;
          gap: 5px;
          color: hsl(215, 20%, 75%);
          font-size: 0.85rem;
        }
        .tt-body strong {
          color: white;
        }
        .tt-balance {
          margin-top: 6px;
          padding-top: 6px;
          border-top: 1px dashed hsl(217, 20%, 25%);
        }
      `}</style>
    </div>
  );
}
