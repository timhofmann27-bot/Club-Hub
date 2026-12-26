import 'dotenv/config';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { openAllTeams } from './src/db/index.ts';
import { forEachTeam } from './src/db/teams.ts';
import { purgeDeletedTeams } from './src/services/teamService.ts';
import { apiRouter } from './src/api/index.ts';
import { PERMISSIONS_POLICY } from './src/api/permissionsPolicy.ts';
import { checkAndSendDeadlineReminders } from './src/services/reminderService.ts';
import { checkAndSendDailyDigest } from './src/services/dailyDigestService.ts';
import { checkAndSendScheduledInvitationSteps } from './src/services/invitationStepService.ts';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

async function startServer() {
  openAllTeams();
  const app = express();
  const PORT = Number(process.env.PORT) || 3001;

  app.set('trust proxy', 1);

  // Security headers - Modified for AI Studio iframe compatibility
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"], // Eval often needed for Vite/HMR
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        imgSrc: ["'self'", "data:", "https://*.tile.openstreetmap.org", "https://*.openstreetmap.org", "https://picsum.photos", "https://lh3.googleusercontent.com"],
        connectSrc: ["'self'", "https://*.sentry.io", "wss:", "ws:", "https://nominatim.openstreetmap.org", "https://*.googleapis.com", "https://api.open-meteo.com", "https://geocoding-api.open-meteo.com"], // Allow WebSockets for Vite and map/weather APIs
        fontSrc: ["'self'", "data:", "https://fonts.gstatic.com"],
        objectSrc: ["'none'"],
        // Komoot-Routen werden als iframe eingebettet (siehe RouteEmbed.tsx).
        // Beide Domains sind noetig: komoot.de antwortet mit 301 auf
        // komoot.com/<lang>/..., und die CSP prueft auch das Redirect-Ziel.
        // Bewusst auf diese Hosts begrenzt — kein Wildcard.
        frameSrc: ["'self'", "https://www.komoot.de", "https://www.komoot.com"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        // SECURITY: only allow our own domain to frame us. External
        // iframing is a clickjacking vector — a transparent overlay can
        // trick users into clicking attacker-chosen actions.
        // (Kept "'self'" only — the previous "'self' *" was added for AI
        // Studio iframe compatibility, but no current code embeds club-hub
        // in an iframe. Re-introduce specific origins here only when a
        // verified embed use case appears.)
        frameAncestors: ["'self'"],
        // Dev-freundlich: Der CSP-Default "upgrade-insecure-requests"
        // zwingt ALLE Subresource-Requests auf HTTPS. Im Dev-Modus wird die
        // App auch plain-HTTP über die LAN-IP aufgesucht (Handy-Test) — dort
        // gäbe es kein TLS und die Seite bliebe schwarz. Nur in Production
        // (Caddy-TLS davor) über „null" entfernen wir das Direktiv nicht.
        upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null,
      }
    },
    crossOriginEmbedderPolicy: false,
    frameguard: false, // Allow iframe embedding
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    // SECURITY: 2-year HSTS with subdomains + preload eligibility. The site
    // is HTTPS-only at the Caddy layer, so we can commit to never serving
    // over plain HTTP. Operators should submit to https://hstspreload.org
    // once they're sure no subdomain will ever serve HTTP. Im Dev-Modus
    // deaktiviert: dort ist plain-HTTP (localhost/LAN) normal und Browsern
    // ist es untersagt, HSTS über ungesicherte Verbindungen zu speichern.
    hsts: process.env.NODE_ENV === 'production' ? {
      maxAge: 63072000,        // 2 years
      includeSubDomains: true,
      preload: true,
    } : false,
    // SECURITY: Block MIME-type sniffing (legacy IE behavior).
    noSniff: true,
    // SECURITY: Disable cross-origin downloads from arbitrary origins.
    crossOriginResourcePolicy: { policy: 'same-site' },
    // SECURITY: Don't allow Adobe Flash/PDF embedding of the site.
    originAgentCluster: true,
  }));

  // Separate middleware for Permissions-Policy + additional security headers
  // not covered by helmet.
  app.use((req, res, next) => {
    // EIN Header — ein zweiter setHeader-Aufruf würde ihn komplett ersetzen.
    // camera=(self) für den QR-Scanner (/checkin), geolocation=(self) für
    // TransitPlanner, alles andere gesperrt (siehe src/api/permissionsPolicy.ts).
    res.setHeader('Permissions-Policy', PERMISSIONS_POLICY);
    // SECURITY: Force clients to respect the content-type we serve.
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // SECURITY: Tell legacy IE/Chrome to not auto-open downloads.
    res.setHeader('X-Download-Options', 'noopen');
    // SECURITY: Block Adobe cross-domain policy file loading.
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    next();
  });

  app.disable('x-powered-by');

  // SECURITY: hard cap body sizes. Previous defaults (1024mb) were a trivial DoS
  // vector — an attacker could OOM the process with a single request. 5mb covers
  // all normal JSON payloads and matches the small binary uploads we serve via
  // express.raw (image/video octet-stream). Increase only with a documented
  // business reason.
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ limit: '5mb', extended: true }));
  app.use(express.raw({ limit: '5mb', type: ['image/*', 'video/*', 'application/octet-stream'] })); // For binary uploads
  app.use(cookieParser());

  // SECURITY: CSRF protection on all state-changing API requests. Mounted
  // before the API routes so POST/PUT/PATCH/DELETE get validated.
  // GETs receive a csrf_token cookie that the frontend echoes back in
  // the X-CSRF-Token header on subsequent POSTs. Bearer-authenticated
  // requests (mobile / API clients) are exempt.
  const { csrfProtection } = await import('./src/api/csrf.ts');
  app.use('/api', csrfProtection());

  // API Routes
  app.use('/api', apiRouter);

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server: undefined as any },
        allowedHosts: true as any,
      },
      appType: 'spa',
    });
    // Schlanker Login-Entry (MPA): /login liefert login.html (transformiert),
    // nicht die schwere App-Shell. Muss VOR den Vite-Middlewares liegen,
    // sonst greift der SPA-Fallback des Dev-Servers.
    app.get(['/login', '/admin/login'], async (_req, res) => {
      try {
        const { readFile } = await import('node:fs/promises');
        let html = await readFile(path.join(process.cwd(), 'login.html'), 'utf-8');
        html = await vite.transformIndexHtml('/login', html);
        res.setHeader('Content-Type', 'text/html');
        res.send(html);
      } catch (e) {
        console.error('[Login-Entry] Fehler beim Transformieren von login.html:', e);
        res.status(500).send('Login-Seite konnte nicht geladen werden');
      }
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    // Schlanker Login-Entry (MPA): /login bedient den separaten Bundle.
    // Muss VOR dem SPA-Fallback liegen.
    app.get(['/login', '/admin/login'], (req, res) => {
      res.sendFile(path.join(distPath, 'login.html'));
    });
    // Serve hashed assets with immutable caching (content-hash in filename)
    app.use('/assets', express.static(path.join(distPath, 'assets'), {
      maxAge: '365d',
      immutable: true,
      setHeaders: (res) => {
        res.setHeader('cache-control', 'public, max-age=31536000, immutable');
      },
    }));
    app.use(express.static(distPath, { etag: true, lastModified: true }));
    // SPA fallback: only for non-/api paths. /api/* must hit the API router.
    // Without this guard, GET /api/* would return the SPA HTML, breaking
    // REST semantics and any client that does GET-based health/info checks.
    app.get(/^\/(?!api\/).*/, (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  console.log(`Attempting to listen on port ${PORT}...`);
  // Global timeout — 90s für alle Requests (Default Caddy-Timeout-Reserve)
  app.use((req, res, next) => {
    res.setTimeout(90000, () => {
      console.warn('[Timeout] Request abgebrochen:', req.method, req.originalUrl);
      if (!res.headersSent) {
        res.status(504).json({ error: 'Zeitüberschreitung' });
      }
    });
    next();
  });

  app.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);

    // Deadline reminder & auto-strikes scheduler — runs every 15 minutes
    const INTERVAL_MS = 15 * 60 * 1000;
    const runReminders = async () => {
      await forEachTeam('Reminder', checkAndSendDeadlineReminders);
      await forEachTeam('Digest', () => checkAndSendDailyDigest());
      await forEachTeam('InvitationSteps', () => checkAndSendScheduledInvitationSteps());
      try {
        purgeDeletedTeams();
      } catch (err) {
        console.error('[Teams] Aufräumen fehlgeschlagen:', err);
      }
    };
    runReminders(); // run once on startup to catch any missed windows
    setInterval(runReminders, INTERVAL_MS);
    console.log('[Reminder] Frist-Erinnerungen, Tages-Überblick & Einladungs-Stufen aktiv (alle 15 min). Strikes werden ausschließlich manuell vergeben.');
  });
}

// Global error handlers
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
});

startServer().catch(err => {
  console.error('Failed to start server:', err);
  process.exit(1);
});