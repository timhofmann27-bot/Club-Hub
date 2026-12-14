import React, { useState, useEffect, useRef } from 'react';
import { Loader2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { haptics } from '../../lib/haptics';

interface PullToRefreshProps {
  onRefresh: () => Promise<any>;
  children: React.ReactNode;
  disabled?: boolean;
}

export default function PullToRefresh({ onRefresh, children, disabled = false }: PullToRefreshProps) {
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  
  const startY = useRef(0);
  const isPulling = useRef(false);
  const hasVibrated = useRef(false);
  const THRESHOLD = 70; // activation distance in px
  const MAX_PULL = 110; // max distance in px

  const handleTouchStart = (e: TouchEvent) => {
    if (disabled || refreshing) return;

    // Swipe-Karten (RSVP) besitzen eine eigene Wisch-Geste — Pull-to-Refresh
    // darf sie nicht abfangen, sonst blockiert preventDefault die Karte.
    if ((e.target as HTMLElement | null)?.closest?.('[data-swipe-card]')) return;

    // Only trigger pull-to-refresh if we are scrolled to the very top of the window
    if (window.scrollY === 0) {
      startY.current = e.touches[0].clientY;
      isPulling.current = true;
      hasVibrated.current = false;
    }
  };

  const handleTouchMove = (e: TouchEvent) => {
    if (!isPulling.current || disabled || refreshing) return;

    const currentY = e.touches[0].clientY;
    const diff = currentY - startY.current;

    if (diff <= 0) {
      setPullDistance(0);
      isPulling.current = false;
      return;
    }

    // Apply fluid resistance (power of 0.85 makes it feel elastic)
    const distance = Math.min(MAX_PULL, Math.pow(diff, 0.85));
    
    // Prevent normal scrolling down when pulling the refresh indicator
    if (distance > 10) {
      if (e.cancelable) e.preventDefault();
      setPullDistance(distance);
    }

    // Tick haptic feedback once when user pulls past the threshold
    if (distance >= THRESHOLD && !hasVibrated.current) {
      haptics.lightClick();
      hasVibrated.current = true;
    }
  };

  const handleTouchEnd = async () => {
    if (!isPulling.current || disabled || refreshing) return;

    isPulling.current = false;
    
    if (pullDistance >= THRESHOLD) {
      setRefreshing(true);
      setPullDistance(THRESHOLD); // keep visible at threshold while refreshing
      haptics.success();

      try {
        await onRefresh();
      } catch (err) {
        // safe error boundary
      } finally {
        setRefreshing(false);
        setPullDistance(0);
      }
    } else {
      setPullDistance(0);
    }
  };

  useEffect(() => {
    // Add touch listeners to window or parent element directly with { passive: false } 
    // to allow preventDefault working on iOS safari.
    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: false });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });

    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
    };
  }, [pullDistance, refreshing, disabled]);

  return (
    <div className="relative w-full h-full min-h-[calc(100dvh-140px)]">
      {/* Pull Indicator Container */}
      <AnimatePresence>
        {(pullDistance > 10 || refreshing) && (
          <motion.div
            initial={{ opacity: 0, y: -40, scale: 0.8 }}
            animate={{ 
              opacity: 1, 
              y: pullDistance - 45, 
              scale: 1,
              rotate: refreshing ? 0 : pullDistance * 3 
            }}
            exit={{ opacity: 0, y: -40, scale: 0.8 }}
            transition={refreshing ? { duration: 0.2 } : { type: 'spring', stiffness: 400, damping: 28 }}
            className="absolute left-1/2 -translate-x-1/2 z-[100] pointer-events-none"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-full border border-accent/30 bg-surface-elevated">
              {refreshing ? (
                <Loader2 className="h-5 w-5 animate-spin text-accent" />
              ) : (
                <svg
                  className="h-5 w-5 text-accent"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M19.5 12c0-1.232-.046-2.453-.138-3.662a4.006 4.006 0 00-3.7-3.7 48.656 48.656 0 00-7.324 0 4.006 4.006 0 00-3.7 3.7C4.68 10.08 4.5 11.232 4.5 12.5v.5m15 0c0 1.232-.046 2.453-.138 3.662a4.006 4.006 0 01-3.7 3.7 48.656 48.656 0 01-7.324 0 4.006 4.006 0 01-3.7-3.7C4.68 14.92 4.5 13.768 4.5 12.5v-.5m0 0l-3.5 3.5m3.5-3.5l3.5 3.5"
                  />
                </svg>
              )}
            </div>
            
            {/* Elegant threshold glow */}
            {pullDistance >= THRESHOLD && !refreshing && (
              <motion.div
                layoutId="pull-glow"
                className="absolute -inset-1 rounded-full bg-accent/10 blur-md -z-10"
                animate={{ scale: [1, 1.2, 1] }}
                transition={{ repeat: Infinity, duration: 1.5 }}
              />
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Render children inside container */}
      <div className="w-full h-full">
        {children}
      </div>
    </div>
  );
}
