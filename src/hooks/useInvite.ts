import { useEffect, useState } from 'react';

export interface Invite { teamName: string | null; needsApproval: boolean }

/** Prüft einen Einladungs-Code. Ohne Code bleibt beides leer. */
export function useInvite(code: string | null | undefined): { invite: Invite | null; error: string | null } {
  const [state, setState] = useState<{ code: string; invite: Invite | null; error: string | null } | null>(null);
  useEffect(() => {
    if (!code) return;
    let active = true;
    const done = (invite: Invite | null, error: string | null) => { if (active) setState({ code, invite, error }); };
    fetch(`/api/public/join/${encodeURIComponent(code)}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (res.ok) done(data, null);
        else done(null, data.error || 'Die Einladung konnte nicht geprüft werden. Bitte später noch einmal versuchen.');
      })
      .catch(() => done(null, 'Netzwerkfehler. Bitte Verbindung prüfen und noch einmal versuchen.'));
    return () => { active = false; };
  }, [code]);
  return code && state?.code === code ? { invite: state.invite, error: state.error } : { invite: null, error: null };
}
