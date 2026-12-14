/**
 * Exports an array of objects to a CSV file and triggers download
 */
export function downloadCSV(data: any[], filename: string, headers?: string[]) {
  if (data.length === 0) return;

  // Use provided headers or auto-detect from first object
  const csvHeaders = headers || Object.keys(data[0]);

  // Build CSV content
  const rows = [
    csvHeaders.join(','),
    ...data.map(row =>
      csvHeaders.map(header => {
        const value = row[header] ?? '';
        // Escape values with commas, quotes, or newlines
        const stringValue = String(value);
        if (stringValue.includes(',') || stringValue.includes('"') || stringValue.includes('\n')) {
          return `"${stringValue.replace(/"/g, '""')}"`;
        }
        return stringValue;
      }).join(',')
    )
  ];

  const csvContent = rows.join('\n');

  // Add BOM for Excel compatibility with German characters
  const bom = '\uFEFF';
  const blob = new Blob([bom + csvContent], { type: 'text/csv;charset=utf-8' });
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${filename}.csv`;
  anchor.click();
  window.URL.revokeObjectURL(url);
}

/**
 * Formats invitees data for CSV export
 */
function formatDateTime(value: string | null | undefined): string {
  if (!value) return '-';
  try {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '-';
    // Deterministisch dd.MM.yyyy HH:mm — locale-Implementierungen variieren
    // (15.8.2026 vs. 15.08.2026) und würden die CSV uneinheitlich machen.
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return '-';
  }
}

export function formatInviteesForCSV(invitees: any[]): any[] {
  return invitees.map(inv => ({
    Name: inv.name_snapshot || inv.current_name || 'Unbekannt',
    Status: inv.status === 'yes' ? 'Zusage' : inv.status === 'no' ? 'Absage' : inv.status === 'maybe' ? 'Vielleicht' : 'Offen',
    Gäste: inv.guests_count || 0,
    // J3: Kommentar + Antwortzeit mit Uhrzeit (vorher nur Datum, ohne Kommentar).
    Kommentar: inv.comment || '-',
    Antwortzeit: formatDateTime(inv.responded_at),
    Erstellt_Am: formatDateTime(inv.created_at),
    // Keine „Link“-Spalte mehr: öffentliche Einladungslinks gibt es nicht mehr.
  }));
}

/**
 * Exports stats data as CSV
 */
export function formatStatsForCSV(stats: any): any[] {
  return [
    { Kennzahl: 'Gesamt Aktionen', Wert: stats.events },
    { Kennzahl: 'Aktive Personen', Wert: stats.persons },
    { Kennzahl: 'Versendete Einladungen', Wert: stats.invites },
    { Kennzahl: 'Zusagen', Wert: stats.yes_count || 0 },
    { Kennzahl: 'Absagen', Wert: stats.no_count || 0 },
    { Kennzahl: 'Vielleicht', Wert: stats.maybe_count || 0 },
    { Kennzahl: 'Offen', Wert: stats.pending_count || 0 },
    { Kennzahl: 'Archivierte Events', Wert: stats.archived_events || 0 },
    { Kennzahl: 'Archivierungsrate', Wert: `${stats.archived_pct?.toFixed(0) || 0}%` }
  ];
}