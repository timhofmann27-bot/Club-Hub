import React from 'react';
import Sheet from '../ui/Sheet';
import Sticker from '../ui/Sticker';
import Button from '../ui/Button';
import {
  CheckCircle,
  Compass,
  Crown,
  Flame,
  Megaphone,
  Shield,
  Sun,
  Trophy,
  Zap,
} from 'lucide-react';

const achievementIconMap: Record<string, React.ComponentType<any>> = {
  CheckCircle,
  ShieldCheck: Shield,
  Crown,
  Compass,
  Trophy,
  Megaphone,
  Zap,
  Sun,
  Flame,
};

interface AchievementUnlockModalProps {
  achievement: any | null;
  isOpen: boolean;
  onClose: () => void;
}

export default function AchievementUnlockModal({
  achievement,
  isOpen,
  onClose,
}: AchievementUnlockModalProps) {
  const IconComponent = (achievement && achievementIconMap[achievement.icon]) || Trophy;

  // Zentriertes Sheet (Portal, Escape, Fokus) statt handgebautem Overlay
  return (
    <Sheet isOpen={isOpen && !!achievement} onClose={onClose} position="center">
      {achievement && (
        <div className="space-y-5 text-center">
          <div className="flex flex-col items-center">
            <p className="bc-label mb-3 justify-center">Auszeichnung erhalten</p>
            <span className="flex h-16 w-16 items-center justify-center rounded-lg border border-accent/40 bg-accent/12">
              <IconComponent className="h-8 w-8 text-accent" aria-hidden="true" />
            </span>
          </div>

          <div>
            <h2 className="font-display text-2xl font-bold leading-tight text-text">{achievement.title}</h2>
            <p className="mt-1 text-sm text-text-muted">{achievement.description}</p>
          </div>

          <Sticker tone="success" icon={CheckCircle}>Fortschritt aktualisiert</Sticker>

          <Button onClick={onClose} block>
            Weiter
          </Button>
        </div>
      )}
    </Sheet>
  );
}
