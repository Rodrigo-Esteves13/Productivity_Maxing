type StatusDotColor = 'cyan' | 'amber' | 'red' | 'neutral';

interface StatusDotProps {
  color?: StatusDotColor;
  pulse?: boolean;
}

const colorClasses: Record<StatusDotColor, string> = {
  cyan: 'bg-cyan-400',
  amber: 'bg-amber-400',
  red: 'bg-red-400',
  neutral: 'bg-neutral-500',
};

// A dot with a pulsing "halo", used for status indicators such as
// "everything is working"
export default function StatusDot({ color = 'cyan', pulse = true }: StatusDotProps) {
  return (
    <span className="relative inline-flex h-2 w-2">
      {pulse && (
        <span
          className={`absolute inline-flex h-full w-full rounded-full ${colorClasses[color]} opacity-75 animate-ping`}
        />
      )}
      <span className={`relative inline-flex h-2 w-2 rounded-full ${colorClasses[color]}`} />
    </span>
  );
}
