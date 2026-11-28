import type { CanvasShapeType } from '../../types/models';

interface CanvasShapeIconProps {
  type: CanvasShapeType;
  stroke: string;
}

// Each icon is drawn in a normalized 0-100 x 0-100 space and then
// scaled/positioned by the caller's <g transform> (NotebookShapeNode)
// to fit exactly inside the shape box. That same <g> applies
// a clip-path to the shape outline (circle or rounded rectangle),
// so an icon can "bleed" slightly outside the 0-100 space
// (the firewall case below) without ever leaking visually outside
// the box. They are not pixel-for-pixel replicas of the official Cisco icons
// (that is Cisco property), only the same simplified visual idea:
// two opposing arrows for router/switch (packet/frame switching),
// brick wall for firewall, "rack" with LEDs for server,
// monitor+stand for PC, cloud for cloud, signal waves for AP. The
// cloud uses the path of the lucide "Cloud" icon (MIT), already used in the
// rest of the app via lucide-react, only rescaled to this 0-100 space.
export default function NotebookShapeIcon({ type, stroke }: CanvasShapeIconProps) {
  switch (type) {
    case 'router':
      // Cisco draws this as 4 curved arrows radiating from the center, not
      // as a loop. Simplified here to two straight diagonal arrows,
      // crossed in the middle, with a tip at each of the 4 corners
      // (the explicit request: "arrows that intersect diagonally").
      return (
        <g stroke={stroke} strokeWidth={5.5} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M 22 22 L 78 78" />
          <path d="M 78 22 L 22 78" />
          <path d="M 34 26 L 22 22 L 26 34" />
          <path d="M 66 74 L 78 78 L 74 66" />
          <path d="M 66 26 L 78 22 L 74 34" />
          <path d="M 34 74 L 22 78 L 26 66" />
        </g>
      );
    case 'switch':
      return (
        <g stroke={stroke} strokeWidth={5} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M 13 35 H 73" />
          <path d="M 63 26 L 76 35 L 63 44" />
          <path d="M 87 65 H 27" />
          <path d="M 37 56 L 24 65 L 37 74" />
        </g>
      );
    case 'firewall':
      return (
        <g fill={stroke}>
          {/* 4 alternating rows, half-brick offset. The B rows
              deliberately go outside 0-100 (clipped by the shape,
              see NotebookShapeNode) instead of shrinking the end
              bricks, which would leave inconsistent widths. */}
          <rect x={4} y={4} width={30} height={19} rx={1.5} />
          <rect x={37} y={4} width={30} height={19} rx={1.5} />
          <rect x={70} y={4} width={30} height={19} rx={1.5} />
          <rect x={-12.5} y={27} width={30} height={19} rx={1.5} />
          <rect x={20.5} y={27} width={30} height={19} rx={1.5} />
          <rect x={53.5} y={27} width={30} height={19} rx={1.5} />
          <rect x={86.5} y={27} width={30} height={19} rx={1.5} />
          <rect x={4} y={50} width={30} height={19} rx={1.5} />
          <rect x={37} y={50} width={30} height={19} rx={1.5} />
          <rect x={70} y={50} width={30} height={19} rx={1.5} />
          <rect x={-12.5} y={73} width={30} height={19} rx={1.5} />
          <rect x={20.5} y={73} width={30} height={19} rx={1.5} />
          <rect x={53.5} y={73} width={30} height={19} rx={1.5} />
          <rect x={86.5} y={73} width={30} height={19} rx={1.5} />
        </g>
      );
    case 'server':
      return (
        <g stroke={stroke} strokeWidth={3.5} fill="none" strokeLinejoin="round">
          <rect x={14} y={12} width={72} height={20} rx={2} />
          <circle cx={78} cy={22} r={2.6} fill={stroke} stroke="none" />
          <rect x={14} y={40} width={72} height={20} rx={2} />
          <circle cx={78} cy={50} r={2.6} fill={stroke} stroke="none" />
          <rect x={14} y={68} width={72} height={20} rx={2} />
          <circle cx={78} cy={78} r={2.6} fill={stroke} stroke="none" />
        </g>
      );
    case 'pc':
      return (
        <g stroke={stroke} strokeWidth={4.5} fill="none" strokeLinejoin="round">
          <rect x={12} y={10} width={76} height={52} rx={3} />
          <path d="M 40 62 L 36 76 M 60 62 L 64 76" strokeLinecap="round" />
          <path d="M 28 76 H 72" strokeWidth={5} strokeLinecap="round" />
        </g>
      );
    case 'cloud':
      return (
        <g transform="translate(4 0) scale(3.8)">
          <path
            d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"
            fill="none"
            stroke={stroke}
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      );
    case 'ap':
      return (
        <g stroke={stroke} strokeWidth={4.5} fill="none" strokeLinecap="round">
          <circle cx={50} cy={72} r={7} fill={stroke} stroke="none" />
          <path d="M 32 55 A 26 26 0 0 1 68 55" />
          <path d="M 20 39 A 42 42 0 0 1 80 39" />
        </g>
      );
    default:
      return null;
  }
}
