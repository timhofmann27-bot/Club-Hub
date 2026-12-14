import React from "react";
import Sheet from "./ui/Sheet";

interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}

/** Delegiert an das einheitliche Sheet-Primitiv (Position: Bottom). */
export default function BottomSheet({ isOpen, onClose, title, children }: BottomSheetProps) {
  return (
    <Sheet isOpen={isOpen} onClose={onClose} title={title} position="bottom">
      {children}
    </Sheet>
  );
}
