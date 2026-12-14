import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Check } from 'lucide-react';
import Panel from '../ui/Panel';
import Button from '../ui/Button';
import { Input, Textarea } from '../ui/Field';
import { PageSkeleton } from '../ui/Skeleton';
import { COIN_EARN_HINT } from '../../lib/coinRewards.ts';
import { formatEuro } from '../../lib/merchPricing';

interface Settings { coin_rate: number; coin_max_percent: number; payment_hint: string }

/** Shop → Reiter „Einstellungen“ (nur Admins): Coins & Bezahlung. */
export default function ShopSettingsAdmin() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch('/api/admin/merch/settings', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Einstellungen konnten nicht geladen werden'))))
      .then(setSettings)
      .catch((e) => toast.error(e.message));
  }, []);

  const saveSettings = async () => {
    if (!settings) return;
    setBusy(true);
    try {
      const res = await fetch('/api/admin/merch/settings', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((data as any).error || 'Fehler');
      toast.success('Einstellungen gespeichert');
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };

  if (!settings) return <PageSkeleton />;

  return (
    <Panel label="Coins & Bezahlung">
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2">
          <Input
            id="ashop-rate"
            label="Coins pro 1 €"
            type="number"
            inputMode="numeric"
            min={1}
            value={settings.coin_rate}
            onChange={(e) => setSettings({ ...settings, coin_rate: Math.max(1, Math.floor(Number(e.target.value) || 1)) })}
          />
          <Input
            id="ashop-max"
            label="Höchstens per Coins (%)"
            type="number"
            inputMode="numeric"
            min={0}
            max={100}
            value={settings.coin_max_percent}
            onChange={(e) => setSettings({ ...settings, coin_max_percent: Math.min(100, Math.max(0, Math.floor(Number(e.target.value) || 0))) })}
          />
        </div>
        <p className="text-sm text-text-dim">
          Beispiel: 500 Coins sind {formatEuro(Math.floor((500 * 100) / settings.coin_rate))} wert; ein 20-€-Shirt lässt sich um höchstens {formatEuro(Math.floor((2000 * settings.coin_max_percent) / 100))} vergünstigen.{' '}
          {COIN_EARN_HINT}
        </p>
        <Textarea
          id="ashop-hint"
          label="Hinweis zur Bezahlung"
          rows={3}
          value={settings.payment_hint}
          onChange={(e) => setSettings({ ...settings, payment_hint: e.target.value })}
          hint="Wird beim Bestellen angezeigt, z. B. „Bar bei Abholung oder PayPal an …“"
        />
        <Button block icon={Check} loading={busy} onClick={saveSettings}>Speichern</Button>
      </div>
    </Panel>
  );
}
