import Svg, { Circle } from 'react-native-svg';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/Type';


type Props = {
  progress: number | null;
  size?: number;
  strokeColor: string;
  trackColor: string;
  textColor: string;
};

export function DownloadRing({
  progress,
  size = 38,
  strokeColor,
  trackColor,
  textColor,
}: Props) {
  const stroke = 4;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const ratio = progress ?? 0;
  const offset = circumference * (1 - ratio);

  return (
    <View
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
      accessibilityRole="progressbar"
      accessibilityLabel="Download progress"
      accessibilityValue={
        progress === null
          ? { text: 'Downloading' }
          : { min: 0, max: 100, now: Math.round(ratio * 100) }
      }
    >
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={trackColor}
          strokeWidth={stroke}
          fill="none"
        />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={strokeColor}
          strokeWidth={stroke}
          fill="none"
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={offset}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <Text style={{ color: textColor, fontSize: 9, fontWeight: '700' }}>
        {progress === null ? '…' : `${Math.round(ratio * 100)}%`}
      </Text>
    </View>
  );
}
