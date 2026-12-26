import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { db, findTeamWith } from '../../db/index.ts';
import { runInTeam } from '../../db/teams.ts';
import { isProd, logAudit } from '../helpers.ts';
import {
  GuestLinkError,
  createGuestLink,
  deleteGuest,
  getGuestLinkAdmin,
  respondGuestLink,
  revokeGuestLink,
  rotateGuestLink,
  validGuestSecrets,
  viewGuestLink,
} from '../guestEventLinks.ts';

const GUEST_COOKIE = 'jt_guest';
const COOKIE_MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;

export const guestRespondLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  message: { error: 'Zu viele Zusagen. Bitte später erneut versuchen.' },
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
});

function noStore(res: { setHeader: (name: string, value: string) => void }) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Vary', 'Cookie');
}

function readSecrets(req: { cookies?: Record<string, unknown> }): string[] {
  const raw = req.cookies?.[GUEST_COOKIE];
  if (typeof raw !== 'string') return [];
  return validGuestSecrets(raw.split('.'));
}

function rememberSecret(res: any, current: string[], secret: string) {
  const next = [secret, ...current.filter((item) => item !== secret)].slice(0, 20);
  res.cookie(GUEST_COOKIE, next.join('.'), {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/api/public/guest-link',
    maxAge: COOKIE_MAX_AGE_MS,
  });
}

function publicStatus(error: unknown) {
  if (!(error instanceof GuestLinkError)) return { status: 400, error: 'Ungültige Anfrage' };
  if (error.code === 'not_found' || error.code === 'revoked' || error.code === 'event_missing') {
    return { status: 404, error: 'Einladung nicht gefunden' };
  }
  if (error.code === 'invalid_name') {
    return { status: 400, error: 'Bitte einen Namen mit 2 bis 60 Zeichen angeben.' };
  }
  if (error.code === 'invalid_status') {
    return { status: 400, error: 'Bitte zu- oder absagen.' };
  }
  if (error.code === 'full') {
    return { status: 429, error: 'Für diese Aktion sind keine weiteren Gäste mehr möglich.' };
  }
  return { status: 400, error: 'Ungültige Anfrage' };
}

export const guestPublicRouter = Router();

// Gäste haben kein Konto: Das Team ergibt sich aus dem Link.
guestPublicRouter.use('/:token', (req, res, next) => {
  noStore(res);
  const team = findTeamWith('SELECT 1 FROM event_guest_links WHERE token = ?', req.params.token);
  if (!team) return res.status(404).json({ error: 'Einladung nicht gefunden' });
  runInTeam(team, next);
});

guestPublicRouter.get('/:token', (req, res) => {
  noStore(res);
  try {
    res.json(viewGuestLink(db, req.params.token, readSecrets(req)));
  } catch (error) {
    const mapped = publicStatus(error);
    res.status(mapped.status).json({ error: mapped.error });
  }
});

guestPublicRouter.post('/:token/respond', guestRespondLimiter, (req, res) => {
  noStore(res);
  try {
    const secrets = readSecrets(req);
    const result = respondGuestLink(db, req.params.token, secrets, {
      name: req.body?.name,
      status: req.body?.status,
    });
    rememberSecret(res, secrets, result.secret);
    res.json(result.view);
  } catch (error) {
    const mapped = publicStatus(error);
    res.status(mapped.status).json({ error: mapped.error });
  }
});

function eventIdFrom(req: { params: { eventId?: string } }): number | null {
  const eventId = parseInt(req.params.eventId ?? '', 10);
  return Number.isFinite(eventId) ? eventId : null;
}

export const guestAdminRouter = Router({ mergeParams: true });

guestAdminRouter.use((_req, res, next) => {
  noStore(res);
  next();
});

guestAdminRouter.get('/', (req: any, res) => {
  const eventId = eventIdFrom(req);
  if (eventId === null) return res.status(400).json({ error: 'Ungültige Event-ID' });
  res.json(getGuestLinkAdmin(db, eventId));
});

guestAdminRouter.post('/', (req: any, res) => {
  const eventId = eventIdFrom(req);
  if (eventId === null) return res.status(400).json({ error: 'Ungültige Event-ID' });
  const actor = typeof req.admin?.username === 'string' ? req.admin.username : null;
  try {
    if (req.body?.rotate === true) {
      rotateGuestLink(db, eventId, actor);
      logAudit('admin', req.admin?.id ?? null, 'guest_link_rotate', { eventId }, req.ip);
    } else {
      try {
        createGuestLink(db, eventId, actor);
        logAudit('admin', req.admin?.id ?? null, 'guest_link_create', { eventId }, req.ip);
      } catch (error) {
        if (error instanceof GuestLinkError && error.code === 'revoked') {
          rotateGuestLink(db, eventId, actor);
          logAudit('admin', req.admin?.id ?? null, 'guest_link_reopen', { eventId }, req.ip);
        } else {
          throw error;
        }
      }
    }
    res.json(getGuestLinkAdmin(db, eventId));
  } catch (error) {
    const mapped = publicStatus(error);
    res.status(mapped.status).json({ error: mapped.error });
  }
});

guestAdminRouter.delete('/', (req: any, res) => {
  const eventId = eventIdFrom(req);
  if (eventId === null) return res.status(400).json({ error: 'Ungültige Event-ID' });
  try {
    revokeGuestLink(db, eventId);
    logAudit('admin', req.admin?.id ?? null, 'guest_link_revoke', { eventId }, req.ip);
    res.json(getGuestLinkAdmin(db, eventId));
  } catch (error) {
    const mapped = publicStatus(error);
    res.status(mapped.status).json({ error: mapped.error });
  }
});

guestAdminRouter.delete('/guests/:guestId', (req: any, res) => {
  const eventId = eventIdFrom(req);
  const guestId = parseInt(req.params.guestId, 10);
  if (eventId === null || !Number.isFinite(guestId)) {
    return res.status(400).json({ error: 'Ungültige ID' });
  }
  if (!deleteGuest(db, eventId, guestId)) {
    return res.status(404).json({ error: 'Gast nicht gefunden' });
  }
  logAudit('admin', req.admin?.id ?? null, 'guest_link_delete_guest', { eventId, guestId }, req.ip);
  res.json(getGuestLinkAdmin(db, eventId));
});
