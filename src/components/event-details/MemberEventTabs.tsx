import type { LucideIcon } from "lucide-react";
import Tabs from "../ui/Tabs";

/**
 * Reiter der Mitglieder-Aktionsansicht: ui/Tabs (underline), klebt direkt
 * unter der App-Kopfzeile (vorher top-0 → rutschte unter den Header) und
 * blutet über den Seitenrand bis an die Kanten.
 */
export interface TabDefinition {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Anzahl der Einträge; 0 wird nicht angezeigt. */
  count?: number;
}

interface MemberEventTabsProps {
  tabs: TabDefinition[];
  activeTab: string;
  onSelect: (id: string) => void;
  /** Wenige Tabs teilen sich die volle Breite statt zu scrollen */
  fill?: boolean;
}

export default function MemberEventTabs({ tabs, activeTab, onSelect, fill = false }: MemberEventTabsProps) {
  return (
    <div className="sticky top-[var(--app-header-h)] z-30 -mx-[var(--page-gutter)] mt-4 bg-surface/95 px-[var(--page-gutter)] backdrop-blur-md">
      <Tabs items={tabs} value={activeTab} onChange={onSelect} label="Bereiche dieser Aktion" fill={fill} swipeable />
    </div>
  );
}
