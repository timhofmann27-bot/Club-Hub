import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PageSkeleton } from '../components/ui/Skeleton';

/**
 * Alte Einladungslinks (/invite/<token>) aus früheren Benachrichtigungen:
 * Die öffentliche Einladungsseite gibt es nicht mehr – geantwortet wird in
 * der App. Liegt innerhalb von AdminLayout, d. h. ohne Login geht es erst
 * zur Anmeldung. Der Server verrät nur der Person, der der Token gehört,
 * die zugehörige Aktion; sonst landet man im Dashboard.
 */
export default function InviteRedirect() {
  const { token } = useParams();
  const navigate = useNavigate();

  useEffect(() => {
    let alive = true;
    fetch(`/api/public/invite/${encodeURIComponent(token ?? '')}`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { event_id?: number }) => {
        if (alive) navigate(d.event_id ? `/events/${d.event_id}` : '/', { replace: true });
      })
      .catch(() => { if (alive) navigate('/', { replace: true }); });
    return () => { alive = false; };
  }, [token, navigate]);

  return (
    <div className="mx-auto max-w-2xl">
      <PageSkeleton />
    </div>
  );
}
