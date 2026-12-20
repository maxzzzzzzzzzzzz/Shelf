import type { ColorValue } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

type TabIconProps = { color: ColorValue; size?: number };

/** Three books standing on a shelf. */
export function ShelfIcon({ color, size = 24 }: TabIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={3} y={7} width={5} height={13} rx={1.2} fill={color} />
      <Rect x={9.5} y={4} width={5} height={16} rx={1.2} fill={color} />
      <Rect x={16} y={9} width={5} height={11} rx={1.2} fill={color} />
      <Path d="M2 21.2h20" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
    </Svg>
  );
}

/** Ascending bar chart. */
export function StatsIcon({ color, size = 24 }: TabIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={4} y={13} width={4} height={7} rx={1.2} fill={color} />
      <Rect x={10} y={9} width={4} height={11} rx={1.2} fill={color} />
      <Rect x={16} y={4} width={4} height={16} rx={1.2} fill={color} />
    </Svg>
  );
}

/** A dog-eared page with a highlighted line. */
export function NotesIcon({ color, size = 24 }: TabIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6 3h9l4 4v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"
        stroke={color}
        strokeWidth={1.6}
        strokeLinejoin="round"
      />
      <Path d="M14.5 3v4.5H19" stroke={color} strokeWidth={1.6} strokeLinejoin="round" />
      <Rect x={8} y={12} width={8} height={2.4} rx={1.2} fill={color} />
      <Path d="M8 17h5" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
    </Svg>
  );
}
