import { isSafeImageUrl } from '../../utils/isSafeImageUrl';

interface AvatarProps {
  initials: string;
  avatarUrl?: string | null;
  alt?: string;
  size?: 'sm' | 'md' | 'lg';
  // Extra classes for the frame (e.g. avatar level).
  ringClass?: string;
}

const sizeClasses = {
  sm: 'h-8 w-8 text-sm',
  md: 'h-16 w-16 text-xl',
  lg: 'h-24 w-24 text-3xl',
};

export default function Avatar({ initials, avatarUrl, alt = 'Avatar', size = 'md', ringClass = '' }: AvatarProps) {
  if (isSafeImageUrl(avatarUrl)) {
    return (
      <img
        src={avatarUrl}
        alt={alt}
        referrerPolicy="no-referrer"
        className={`${sizeClasses[size]} rounded-full object-cover border-2 border-neutral-700 shadow-lg flex-shrink-0 ${ringClass}`}
      />
    );
  }

  return (
    <div
      className={`${sizeClasses[size]} rounded-full bg-blue-600 flex items-center justify-center font-bold text-white shadow-lg flex-shrink-0 ${ringClass}`}
    >
      {initials.toUpperCase()}
    </div>
  );
}
