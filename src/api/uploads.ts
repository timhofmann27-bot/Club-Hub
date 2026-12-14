/**
 * Gemeinsame Helfer für Datei-Uploads (Aktionsfotos, Shop-Artikelbilder).
 */

// Detect real file type from first few bytes (magic bytes).
// Returns the canonical mime + extension, or null if not a real image.
export function detectImageMagic(buf: Buffer): { mime: string; ext: string } | null {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return { mime: 'image/jpeg', ext: '.jpg' };
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return { mime: 'image/png', ext: '.png' };
  // GIF: 47 49 46 38 (37|39) 61
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38 &&
      (buf[4] === 0x37 || buf[4] === 0x39) && buf[5] === 0x61) return { mime: 'image/gif', ext: '.gif' };
  // WEBP: 52 49 46 46 ?? ?? ?? ?? 57 45 42 50
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
      buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50) return { mime: 'image/webp', ext: '.webp' };
  return null;
}

// Helper function to read request stream into Buffer with a size limit (to prevent DoS)
export function readBodyAsBuffer(req: any, maxBytes: number = 1024 * 1024 * 5): Promise<Buffer> {
  // server.ts parst image/*, video/* und octet-stream bereits mit
  // express.raw – dann ist der Stream verbraucht und req.body ein Buffer.
  // Früher wartete diese Funktion dann ewig auf 'end' (Upload hing).
  if (Buffer.isBuffer(req.body)) {
    return req.body.length > maxBytes ? Promise.reject(new Error('Limit exceeded')) : Promise.resolve(req.body);
  }
  if (req.readableEnded || req.complete) return Promise.resolve(Buffer.alloc(0));
  return new Promise((resolve, reject) => {
    const chunks: any[] = [];
    let bytesRead = 0;
    
    const onData = (chunk: any) => {
      chunks.push(chunk);
      bytesRead += chunk.length;
      if (bytesRead > maxBytes) {
        req.removeListener('data', onData);
        req.destroy();
        reject(new Error('Limit exceeded'));
      }
    };
    
    req.on('data', onData);
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', (err: any) => reject(err));
  });
}

