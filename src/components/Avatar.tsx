import React from 'react';
import { cn } from '../lib/utils';
import { getAvatarColor, getInitials } from '../lib/avatar';

interface AvatarProps {
  name: string;
  avatarUrl?: string | null;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const sizeClasses = {
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
  xl: 'w-16 h-16 text-xl'
};

export default function Avatar({ name, avatarUrl, size = 'md', className = '' }: AvatarProps) {
  const sizeClass = sizeClasses[size];
  const bgColor = getAvatarColor(name || 'User');
  const initials = getInitials(name || 'User');

  return (
    <div
      className={cn(sizeClass, 'flex shrink-0 items-center justify-center overflow-hidden rounded-full font-display font-bold text-white ring-1 ring-border-strong', className)}
      style={{
        backgroundColor: avatarUrl ? 'transparent' : bgColor
      }}
    >
      {avatarUrl ? (
        <img
          src={avatarUrl}
          alt={name}
          className="w-full h-full object-cover"
        />
      ) : (
        initials
      )}
    </div>
  );
}