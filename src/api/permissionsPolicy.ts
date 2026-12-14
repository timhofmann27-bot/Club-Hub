/**
 * Permissions-Policy-Header (ein einziger Header — zwei `setHeader`-Aufrufe
 * würden sich gegenseitig überschreiben).
 *
 * - camera=(self): Live-QR-Scanner auf `/checkin` (CheckinScanner)
 * - geolocation=(self): „Anreise planen“ (TransitPlanner)
 * - alles andere bleibt gesperrt.
 */
export const PERMISSIONS_POLICY = [
  'camera=(self)',
  'microphone=()',
  'geolocation=(self)',
  'payment=()',
  'usb=()',
  'magnetometer=()',
  'gyroscope=()',
  'accelerometer=()',
  // FLoC/Topics-Kohorten-Tracking abschalten.
  'interest-cohort=()',
].join(', ');
