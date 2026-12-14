import React, { useState } from 'react';

function getAppBadgeLetters(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  return (name.trim() || '?').slice(0, 2).toUpperCase();
}

interface AppIconBadgeProps {
  name: string;
  iconRef?: string;
}

export const AppIconBadge: React.FC<AppIconBadgeProps> = React.memo(({ name, iconRef }) => {
  const [imageError, setImageError] = useState(false);

  if (iconRef && !imageError && (iconRef.startsWith('https://') || iconRef.startsWith('data:'))) {
    return (
      <img
        src={iconRef}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setImageError(true)}
        className="w-9 h-9 rounded-xl object-cover bg-[#F3F2EE] dark:bg-[#212521] shrink-0"
      />
    );
  }

  return (
    <div className="w-9 h-9 rounded-xl bg-[#F3F2EE] dark:bg-[#212521] flex items-center justify-center text-xs font-semibold text-[#1B4D3E] dark:text-[#9FD8C3] shrink-0">
      {getAppBadgeLetters(name)}
    </div>
  );
});
