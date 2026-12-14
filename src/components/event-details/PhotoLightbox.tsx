import { createPortal } from 'react-dom';
import React, { useEffect, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ChevronLeft, ChevronRight, Download, Trash2, X } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import { haptics } from '../../lib/haptics.ts';

export interface LightboxPhoto {
  id: number;
  url: string;
  creator_name: string;
  created_at: string;
  is_own?: boolean;
}

interface PhotoLightboxProps {
  photos: LightboxPhoto[];
  initialPhotoId: number | null;
  onClose: () => void;
  onDelete?: (photoId: number) => void;
  canDeleteAdmin?: boolean;
}

export default function PhotoLightbox({
  photos,
  initialPhotoId,
  onClose,
  onDelete,
  canDeleteAdmin,
}: PhotoLightboxProps) {
  const [currentIndex, setCurrentIndex] = useState<number>(() => {
    if (!initialPhotoId) return 0;
    const idx = photos.findIndex(p => p.id === initialPhotoId);
    return idx >= 0 ? idx : 0;
  });

  const currentPhoto = photos[currentIndex];
  const hasMultiple = photos.length > 1;

  const handleNext = useCallback(() => {
    if (!hasMultiple) return;
    haptics.lightClick();
    setCurrentIndex(i => (i + 1) % photos.length);
  }, [hasMultiple, photos.length]);

  const handlePrev = useCallback(() => {
    if (!hasMultiple) return;
    haptics.lightClick();
    setCurrentIndex(i => (i - 1 + photos.length) % photos.length);
  }, [hasMultiple, photos.length]);

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight') {
        handleNext();
      } else if (e.key === 'ArrowLeft') {
        handlePrev();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleNext, handlePrev, onClose]);

  if (!currentPhoto) return null;

  const canDelete = onDelete && (currentPhoto.is_own || canDeleteAdmin);

  // Portal an <body>, damit Dock und Seitenübergänge nicht darüber malen
  return createPortal(
    <div
      className="fixed inset-0 z-[150] flex flex-col items-center justify-center bg-black/90 p-4 backdrop-blur-2xl"
      onClick={onClose}
    >
      {/* Top Bar with actions */}
      <div className="absolute top-4 inset-x-4 flex items-center justify-between pointer-events-none">
        {/* Counter indicator */}
        <div className="pointer-events-auto rounded-full border border-white/10 bg-black/60 px-3 py-1 font-mono text-xs font-bold text-white/80 backdrop-blur-md">
          {currentIndex + 1} / {photos.length}
        </div>

        {/* Buttons */}
        <div className="pointer-events-auto flex items-center gap-2">
          {canDelete && (
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                haptics.lightClick();
                onDelete(currentPhoto.id);
              }}
              className="flex h-11 w-11 items-center justify-center rounded-full border border-danger/30 bg-danger/20 text-danger backdrop-blur-md transition-all active:scale-95 hover:bg-danger/30"
              title="Foto löschen"
              aria-label="Foto löschen"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}

          <a
            href={currentPhoto.url}
            download
            onClick={e => e.stopPropagation()}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-white/10 text-white backdrop-blur-md transition-all active:scale-95 hover:bg-white/20"
            title="Herunterladen"
            aria-label="Herunterladen"
          >
            <Download className="h-4 w-4" />
          </a>

          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-white/10 text-white backdrop-blur-md transition-all active:scale-95 hover:bg-white/20"
            title="Schließen"
            aria-label="Schließen"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Prev Navigation Button */}
      {hasMultiple && (
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            handlePrev();
          }}
          className="absolute left-3 sm:left-6 z-10 flex h-12 w-12 items-center justify-center rounded-full border border-white/10 bg-black/50 text-white backdrop-blur-md transition-all active:scale-95 hover:bg-black/75 hover:border-white/30"
          aria-label="Vorheriges Foto"
        >
          <ChevronLeft className="h-6 w-6" />
        </button>
      )}

      {/* Main image container */}
      <div
        className="relative max-h-[80vh] max-w-full flex flex-col items-center justify-center"
        onClick={e => e.stopPropagation()}
      >
        <AnimatePresence mode="wait">
          <motion.img
            key={currentPhoto.id}
            src={currentPhoto.url}
            alt="Event Foto Großansicht"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.2 }}
            className="max-h-[75vh] max-w-full rounded-lg object-contain shadow-2xl border border-white/10"
          />
        </AnimatePresence>

        {/* Metadata caption */}
        <div className="mt-4 text-center">
          <p className="text-sm font-bold text-white">
            Hochgeladen von {currentPhoto.creator_name}
          </p>
          <p className="mt-0.5 text-xs text-white/60">
            {format(parseISO(currentPhoto.created_at), 'dd.MM.yyyy · HH:mm', { locale: de })}
          </p>
        </div>
      </div>

      {/* Next Navigation Button */}
      {hasMultiple && (
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            handleNext();
          }}
          className="absolute right-3 sm:right-6 z-10 flex h-12 w-12 items-center justify-center rounded-full border border-white/10 bg-black/50 text-white backdrop-blur-md transition-all active:scale-95 hover:bg-black/75 hover:border-white/30"
          aria-label="Nächstes Foto"
        >
          <ChevronRight className="h-6 w-6" />
        </button>
      )}
    </div>
    ,
    document.body,
  );
}
