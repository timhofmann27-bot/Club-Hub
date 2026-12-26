import { Router } from 'express';
import { db, encrypt, decrypt } from '../../db/index.ts';
import { JWT_SECRET, isProd, issuePersonSession, logAudit, requirePersonAuth } from '../helpers.ts';
import { registerWithGoogleSchema } from '../schemas.ts';
import { finishRegistration, findRegistration, RegistrationError } from '../../services/registrationService.ts';
import { pushToLinkedAdmins } from './push.ts';
import {
  GOOGLE_CALLBACK_PATH, buildGoogleAuthUrl, createGoogleFlow, exchangeGoogleCode, getGoogleConfig,
  seal, unseal, type GoogleFlow, type GoogleIdentity,
} from '../../services/googleOAuth.ts';

/** Google-Anmeldung, eingehängt unter /api/public/auth/google (vor /public). */
export const googleAuthRouter = Router();

const FLOW_COOKIE = 'club_hub_google_flow';
const SIGNUP_COOKIE = 'club_hub_google_signup';
// lax: Der Rücksprung von Google ist eine normale Seitennavigation (GET).
const cookieOptions = { httpOnly: true, secure: isProd, sameSite: 'lax' as const, path: '/api/public/auth/google' };
const TEN_MINUTES = 10 * 60 * 1000;

const redirectUri = (req: any) => `${req.protocol}://${req.get('host')}${GOOGLE_CALLBACK_PATH}`;

function beginFlow(req: any, res: any, flow: GoogleFlow): string | null {
  const config = getGoogleConfig();
  if (!config) return null;
  res.cookie(FLOW_COOKIE, seal(flow, JWT_SECRET, 'flow'), { ...cookieOptions, maxAge: TEN_MINUTES });
  return buildGoogleAuthUrl(config, redirectUri(req), flow);
}

const findByGoogleId = (sub: string) =>
  db.prepare('SELECT id, name FROM persons WHERE google_id = ? AND deleted_at IS NULL').get(sub) as { id: number; name: string } | undefined;

/** Kann sich die Person auch ohne Google anmelden (eigenes oder Admin-Passwort)? */
function hasPassword(personId: number): boolean {
  return !!db.prepare(`
    SELECT 1 FROM persons p WHERE p.id = ? AND (p.password_hash IS NOT NULL
      OR EXISTS (SELECT 1 FROM admin_users a WHERE a.person_id = p.id AND a.password_hash IS NOT NULL))
  `).get(personId);
}

googleAuthRouter.get('/', (_req, res) => {
  res.json({ enabled: !!getGoogleConfig() });
});

googleAuthRouter.get('/status', requirePersonAuth, (req: any, res) => {
  const row = db.prepare('SELECT google_id, google_email FROM persons WHERE id = ?').get(req.person.id) as
    { google_id: string | null; google_email: string | null } | undefined;
  if (!row) return res.status(404).json({ error: 'Kein Mitgliedsprofil vorhanden' });
  res.json({
    enabled: !!getGoogleConfig(),
    linked: !!row.google_id,
    email: row.google_id && row.google_email ? decrypt(row.google_email) : null,
    hasPassword: hasPassword(req.person.id),
  });
});

googleAuthRouter.get('/start', (req, res) => {
  const code = typeof req.query.code === 'string' ? req.query.code.slice(0, 64) : undefined;
  const url = beginFlow(req, res, createGoogleFlow({ code, toDeletion: req.query.weiter === 'konto-loeschen' }));
  res.redirect(url ?? '/login?google=aus');
});

googleAuthRouter.post('/link', requirePersonAuth, (req: any, res) => {
  const url = beginFlow(req, res, createGoogleFlow({ linkPersonId: req.person.id }));
  if (!url) return res.status(503).json({ error: 'Google-Anmeldung ist nicht eingerichtet' });
  res.json({ url });
});

googleAuthRouter.delete('/link', requirePersonAuth, (req: any, res) => {
  if (!hasPassword(req.person.id)) {
    return res.status(409).json({ error: 'Lege zuerst ein Passwort fest, sonst kommst du nicht mehr in dein Konto.' });
  }
  db.prepare('UPDATE persons SET google_id = NULL, google_email = NULL WHERE id = ?').run(req.person.id);
  logAudit('person', req.person.id, 'GOOGLE_UNLINKED', {}, req.ip);
  res.json({ success: true });
});

function linkAccount(req: any, personId: number, identity: GoogleIdentity): string {
  const owner = db.prepare('SELECT id FROM persons WHERE google_id = ?').get(identity.sub) as { id: number } | undefined;
  if (owner && owner.id !== personId) return 'vergeben';
  const result = db.prepare('UPDATE persons SET google_id = ?, google_email = ? WHERE id = ? AND deleted_at IS NULL')
    .run(identity.sub, identity.email ? encrypt(identity.email) : null, personId);
  if (result.changes !== 1) return 'fehler';
  logAudit('person', personId, 'GOOGLE_LINKED', {}, req.ip);
  return 'verknuepft';
}

googleAuthRouter.get('/callback', async (req, res) => {
  const flow = unseal<GoogleFlow>(req.cookies?.[FLOW_COOKIE], JWT_SECRET, 'flow');
  res.clearCookie(FLOW_COOKIE, cookieOptions);
  const back = (result: string) =>
    res.redirect(flow?.linkPersonId ? `/einstellungen?tab=konto&google=${result}` : `/login?google=${result}`);

  const config = getGoogleConfig();
  if (!config) return back('aus');
  if (!flow || req.query.state !== flow.state) return back('fehler');
  if (req.query.error) return back(req.query.error === 'access_denied' ? 'abgebrochen' : 'fehler');
  if (typeof req.query.code !== 'string') return back('fehler');

  try {
    const identity = await exchangeGoogleCode(config, redirectUri(req), req.query.code, flow);
    if (flow.linkPersonId) return back(linkAccount(req, flow.linkPersonId, identity));

    const person = findByGoogleId(identity.sub);
    if (person) {
      issuePersonSession(req, res, person.id, person.name);
      logAudit('person', person.id, 'LOGIN_SUCCESS', { method: 'google' }, req.ip);
      return res.redirect(flow.toDeletion ? '/einstellungen?tab=konto' : '/');
    }

    // Unbekanntes Google-Konto: NICHT automatisch beitreten lassen und auch
    // nicht über die E-Mail zuordnen (Adressen im Profil sind ungeprüft).
    // Erst ein gültiger Zugangsschlüssel legt das Profil an.
    res.cookie(SIGNUP_COOKIE, seal(identity, JWT_SECRET, 'signup'), { ...cookieOptions, maxAge: TEN_MINUTES });
    return res.redirect(`/register?google=1${flow.code ? `&code=${encodeURIComponent(flow.code)}` : ''}`);
  } catch (e) {
    console.error('[google] Anmeldung fehlgeschlagen:', e instanceof Error ? e.message : e);
    return back('fehler');
  }
});

/** Für /register?google=1: Welches Google-Konto wartet auf den Zugangsschlüssel? */
googleAuthRouter.get('/signup', (req, res) => {
  const identity = unseal<GoogleIdentity>(req.cookies?.[SIGNUP_COOKIE], JWT_SECRET, 'signup');
  res.setHeader('Cache-Control', 'no-store');
  res.json(identity ? { pending: true, email: identity.email, name: identity.name } : { pending: false });
});

googleAuthRouter.post('/register', (req, res) => {
  const identity = unseal<GoogleIdentity>(req.cookies?.[SIGNUP_COOKIE], JWT_SECRET, 'signup');
  if (!identity) return res.status(410).json({ error: 'Die Google-Anmeldung ist abgelaufen. Bitte noch einmal starten.' });
  const parsed = registerWithGoogleSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Ungültige Eingabedaten' });
  try {
    if (findByGoogleId(identity.sub)) throw new RegistrationError(409, 'Dieses Google-Konto ist schon verknüpft. Bitte direkt anmelden.');
    const { code, username } = parsed.data;
    const result = finishRegistration(db, findRegistration(db, code, username), username, {
      googleId: identity.sub,
      googleEmail: identity.email ? encrypt(identity.email) : null,
    });
    res.clearCookie(SIGNUP_COOKIE, cookieOptions);
    issuePersonSession(req, res, result.personId, result.personName);
    logAudit('person', result.personId, 'REGISTERED', { method: 'google' }, req.ip);
    pushToLinkedAdmins({ title: 'Neues Mitglied registriert', body: result.notice, url: '/persons' })
      .catch((err) => console.error('[push] admin register', err));
    res.json({ success: true });
  } catch (e: any) {
    if (e instanceof RegistrationError) return res.status(e.status).json({ error: e.message });
    if (e?.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'Benutzername ist bereits vergeben' });
    console.error('[google] Registrierung fehlgeschlagen:', e);
    res.status(500).json({ error: 'Registrierung fehlgeschlagen' });
  }
});
