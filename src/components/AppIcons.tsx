import React from 'react';
import Svg, { Circle, ClipPath, Defs, G, Line, Path, Polyline, Rect } from 'react-native-svg';
import { colors } from '../theme/tokens';

export interface IconProps {
  size?: number;
  color?: string;
  strokeWidth?: number;
}

export function HomeIcon({ size = 22, color = colors.ink, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M3.5 10.5L12 3.5L20.5 10.5V19.5C20.5 20.1 20.1 20.5 19.5 20.5H14.5V14.5H9.5V20.5H4.5C3.9 20.5 3.5 20.1 3.5 19.5V10.5Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function CameraIcon({ size = 22, color = colors.ink, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 8.5C4 7.4 4.9 6.5 6 6.5H8L9.2 4.5H14.8L16 6.5H18C19.1 6.5 20 7.4 20 8.5V17.5C20 18.6 19.1 19.5 18 19.5H6C4.9 19.5 4 18.6 4 17.5V8.5Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <Circle cx={12} cy={13} r={3.2} stroke={color} strokeWidth={strokeWidth} />
    </Svg>
  );
}

export function GalleryIcon({ size = 20, color = colors.ink, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={3.5} y={4.5} width={17} height={15} rx={3} stroke={color} strokeWidth={strokeWidth} />
      <Circle cx={8.8} cy={9.3} r={1.6} fill={color} />
      <Path
        d="M4.5 16.5L9.5 11.8L13.5 15.5L16.2 13L19.8 16.5"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function GridIcon({ size = 22, color = colors.ink, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={4} y={4} width={7} height={7} rx={2} stroke={color} strokeWidth={strokeWidth} />
      <Rect x={13} y={4} width={7} height={7} rx={2} stroke={color} strokeWidth={strokeWidth} />
      <Rect x={4} y={13} width={7} height={7} rx={2} stroke={color} strokeWidth={strokeWidth} />
      <Rect x={13} y={13} width={7} height={7} rx={2} stroke={color} strokeWidth={strokeWidth} />
    </Svg>
  );
}

export function CheckCircleIcon({ size = 22, color = colors.ink, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={8.5} stroke={color} strokeWidth={strokeWidth} />
      <Polyline
        points="8.5 12.2 11 14.7 15.8 9.6"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function SettingsIcon({ size = 22, color = colors.ink, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={3} stroke={color} strokeWidth={strokeWidth} />
      <Path
        d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.02 1.41 1.1H21a2 2 0 1 1 0 4h-.09c-.64.08-1.15.5-1.51 1Z"
        stroke={color}
        strokeWidth={strokeWidth - 0.15}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function TypeIcon({ size = 20, color = colors.ink, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={4} y={4.5} width={16} height={15} rx={3} stroke={color} strokeWidth={strokeWidth} />
      <Path
        d="M8.5 9.5H15.5M8.5 13H13.5M8.5 16.2H11.5"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function BarcodeIcon({ size = 20, color = colors.ink, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 7V5.5C4 4.7 4.7 4 5.5 4H7M17 4H18.5C19.3 4 20 4.7 20 5.5V7M20 17V18.5C20 19.3 19.3 20 18.5 20H17M7 20H5.5C4.7 20 4 19.3 4 18.5V17"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
      <Line x1={8} y1={8.5} x2={8} y2={15.5} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      <Line x1={11} y1={8.5} x2={11} y2={15.5} stroke={color} strokeWidth={1.3} strokeLinecap="round" />
      <Line x1={13.5} y1={8.5} x2={13.5} y2={15.5} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      <Line x1={16} y1={8.5} x2={16} y2={15.5} stroke={color} strokeWidth={1.3} strokeLinecap="round" />
    </Svg>
  );
}

export function SearchIcon({ size = 20, color = colors.ink, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={11} cy={11} r={6.5} stroke={color} strokeWidth={strokeWidth} />
      <Line x1={16} y1={16} x2={20} y2={20} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

export function ChevronLeftIcon({ size = 18, color = colors.ink, strokeWidth = 2.1 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Polyline points="15 6 9 12 15 18" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function ChevronRightIcon({ size = 18, color = colors.ink, strokeWidth = 2.1 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Polyline points="9 6 15 12 9 18" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function PlusIcon({ size = 20, color = colors.ink, strokeWidth = 2.2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Line x1={12} y1={5} x2={12} y2={19} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      <Line x1={5} y1={12} x2={19} y2={12} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

export function MinusIcon({ size = 18, color = colors.ink, strokeWidth = 2.2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Line x1={6} y1={12} x2={18} y2={12} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

export function XIcon({ size = 20, color = colors.ink, strokeWidth = 2.1 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Line x1={6} y1={6} x2={18} y2={18} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      <Line x1={18} y1={6} x2={6} y2={18} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

export function CheckIcon({ size = 18, color = colors.ink, strokeWidth = 2.3 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Polyline points="5 12.5 10 17.5 19.5 7.5" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function TrashIcon({ size = 18, color = colors.danger, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M4.5 7H19.5" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      <Path d="M9 7V5C9 4.4 9.4 4 10 4H14C14.6 4 15 4.4 15 5V7" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      <Path
        d="M6.5 7L7.4 19C7.5 19.8 8.2 20.5 9 20.5H15C15.8 20.5 16.5 19.8 16.6 19L17.5 7"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function ShareIcon({ size = 18, color = colors.ink, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 4V14.5" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      <Polyline points="8 8 12 4 16 8" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
      <Path
        d="M5 13V18.5C5 19.3 5.7 20 6.5 20H17.5C18.3 20 19 19.3 19 18.5V13"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function SparklesIcon({ size = 18, color = colors.primary, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 3L13.9 8.8L19.5 10.5L13.9 12.2L12 18L10.1 12.2L4.5 10.5L10.1 8.8L12 3Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <Path d="M18.5 16L19.2 18L21.2 18.7L19.2 19.4L18.5 21.4L17.8 19.4L15.8 18.7L17.8 18L18.5 16Z" fill={color} />
    </Svg>
  );
}

export function KeyIcon({ size = 18, color = colors.ink, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={8.5} cy={12} r={4} stroke={color} strokeWidth={strokeWidth} />
      <Path d="M12.5 12H20.5M17.5 12V15.5M20 12V14.5" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

export function ShieldIcon({ size = 18, color = colors.protein, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 3.5L19 6.5V12C19 16.5 15.9 19.6 12 21C8.1 19.6 5 16.5 5 12V6.5L12 3.5Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <Polyline points="9 12.2 11.2 14.4 15.5 9.8" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function FlameIcon({ size = 16, color = colors.primary }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12.5 2.5C12.5 2.5 17 6.8 17 12.2C17 15.8 14.8 18.8 12 20.5C9.2 18.8 7 15.8 7 12.2C7 10.2 7.8 8.4 8.9 7C9.1 8.8 10.3 9.7 10.3 9.7C10.3 9.7 10.6 5.8 12.5 2.5Z"
        fill={color}
      />
      <Path
        d="M12 19.2C10.6 18.2 9.7 16.7 9.7 15C9.7 13.5 10.6 12.2 12 11.2C13.4 12.2 14.3 13.5 14.3 15C14.3 16.7 13.4 18.2 12 19.2Z"
        fill="#FFF3EB"
      />
    </Svg>
  );
}

/** A runner mid-stride. */
export function RunnerIcon({ size = 18, color = colors.primary, strokeWidth = 2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      <Circle cx="15.5" cy="4.2" r="1.9" fill={color} stroke="none" />
      <Path d="M6.5 10.2 9.8 7.4l3.9 1.3-2.6 5.1 3.4 2.6-1 4.6" />
      <Path d="M13.7 8.7l2.2 3 3.3.5" />
      <Path d="M10.3 15.2 8.6 17.9l-4.3-.3" />
    </Svg>
  );
}

export function DropletIcon({ size = 18, color = colors.fat, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 3.5C12 3.5 6 10.2 6 14.5C6 17.8 8.7 20.5 12 20.5C15.3 20.5 18 17.8 18 14.5C18 10.2 12 3.5 12 3.5Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function UtensilsIcon({ size = 18, color = colors.carbsDark, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M7 4V11C7 12.1 7.9 13 9 13V20M9 4V9M11 4V11C11 12.1 10.1 13 9 13" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M16 4V20M16 4C18.2 4 19 6.5 19 9.5C19 11.5 17.8 13 16 13" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function BanIcon({ size = 18, color = colors.protein, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={8} stroke={color} strokeWidth={strokeWidth} />
      <Line x1={6.5} y1={17.5} x2={17.5} y2={6.5} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

export function TargetIcon({ size = 18, color = colors.primary, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={8} stroke={color} strokeWidth={strokeWidth} />
      <Circle cx={12} cy={12} r={4.2} stroke={color} strokeWidth={strokeWidth} />
      <Circle cx={12} cy={12} r={1.3} fill={color} />
    </Svg>
  );
}

export function DumbbellIcon({ size = 18, color = colors.inkSecondary, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Line x1={7} y1={12} x2={17} y2={12} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      <Rect x={4.5} y={8} width={2.8} height={8} rx={1} stroke={color} strokeWidth={strokeWidth} />
      <Rect x={16.7} y={8} width={2.8} height={8} rx={1} stroke={color} strokeWidth={strokeWidth} />
      <Line x1={2.5} y1={10} x2={2.5} y2={14} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      <Line x1={21.5} y1={10} x2={21.5} y2={14} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

export function CopyIcon({ size = 16, color = colors.ink, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={8.5} y={8.5} width={11} height={11} rx={2.5} stroke={color} strokeWidth={strokeWidth} />
      <Path
        d="M15.5 8.5V6.5C15.5 5.4 14.6 4.5 13.5 4.5H6.5C5.4 4.5 4.5 5.4 4.5 6.5V13.5C4.5 14.6 5.4 15.5 6.5 15.5H8.5"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function RefreshIcon({ size = 16, color = colors.ink, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M19.5 12A7.5 7.5 0 1 1 17.3 6.7L20 9.2" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
      <Polyline points="20 4.5 20 9.2 15.3 9.2" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function DownloadIcon({ size = 17, color = colors.ink, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 4V15" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      <Polyline points="8 11 12 15 16 11" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M5 17V18.5C5 19.3 5.7 20 6.5 20H17.5C18.3 20 19 19.3 19 18.5V17" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

export function HeartIcon({ size = 17, color = colors.danger, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 20S4.5 15.2 4.5 9.5C4.5 7 6.5 5 9 5C10.5 5 11.4 5.7 12 6.8C12.6 5.7 13.5 5 15 5C17.5 5 19.5 7 19.5 9.5C19.5 15.2 12 20 12 20Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function BellIcon({ size = 17, color = colors.ink, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M18 16.5H6L7.5 14.2V10C7.5 7.2 9.5 5 12 5C14.5 5 16.5 7.2 16.5 10V14.2L18 16.5Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <Path d="M10 17.5C10.3 18.7 11.1 19.5 12 19.5C12.9 19.5 13.7 18.7 14 17.5" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

/** The app's face: Kaki the otter in a headband. Same drawing as the app icon. */
export function OtterMark({ size = 28 }: { size?: number }) {
  const fur = '#7A4B2E';
  const dark = '#5C3620';
  const ink = '#24150D';
  const head = 'M512 232C716 232 880 330 880 548C880 742 716 838 512 838C308 838 144 742 144 548C144 330 308 232 512 232Z';
  return (
    <Svg width={size} height={size} viewBox="0 0 1024 1024">
      <Defs>
        <ClipPath id="otter-head">
          <Path d={head} />
        </ClipPath>
      </Defs>
      <Rect width={1024} height={1024} rx={236} fill={colors.primary} />
      <G transform="translate(-51 -70) scale(1.1)">
        <Circle cx={196} cy={398} r={62} fill={fur} />
        <Circle cx={828} cy={398} r={62} fill={fur} />
        <Path d={head} fill={fur} />
        <G clipPath="url(#otter-head)">
          <Path d="M100 430C260 350 764 350 924 430V318C764 238 260 238 100 318Z" fill="#FFFFFF" />
          <Path d="M100 392C260 312 764 312 924 392V356C764 276 260 276 100 356Z" fill={colors.primary} />
          <Path
            d="M512 560C560 506 676 500 752 566C812 618 900 600 920 560V900H104V560C124 600 212 618 272 566C348 500 464 506 512 560Z"
            fill="#F6E3C8"
          />
        </G>
        <Circle cx={340} cy={506} r={46} fill={ink} />
        <Circle cx={684} cy={506} r={46} fill={ink} />
        <Path d="M512 556C584 556 622 576 622 610C622 652 562 690 512 690C462 690 402 652 402 610C402 576 440 556 512 556Z" fill={ink} />
        <Path
          d="M512 686V716M512 716C496 762 430 770 396 734M512 716C528 762 594 770 628 734"
          stroke={ink}
          strokeWidth={24}
          strokeLinecap="round"
          fill="none"
        />
        {size >= 40 ? (
          <Path
            d="M330 652C270 640 214 640 164 652M334 690C280 692 226 704 182 726M694 652C754 640 810 640 860 652M690 690C744 692 798 704 842 726"
            stroke={dark}
            strokeWidth={12}
            strokeLinecap="round"
            fill="none"
          />
        ) : null}
      </G>
    </Svg>
  );
}

export function ExternalLinkIcon({ size = 15, color = colors.primary, strokeWidth = 2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M14 5H19V10" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
      <Line x1={19} y1={5} x2={11} y2={13} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      <Path d="M18 14V18.5C18 19.3 17.3 20 16.5 20H5.5C4.7 20 4 19.3 4 18.5V7.5C4 6.7 4.7 6 5.5 6H10" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

export function EyeIcon({ size = 17, color = colors.inkMuted, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M2.5 12S6 6 12 6S21.5 12 21.5 12S18 18 12 18S2.5 12 2.5 12Z" stroke={color} strokeWidth={strokeWidth} strokeLinejoin="round" />
      <Circle cx={12} cy={12} r={2.8} stroke={color} strokeWidth={strokeWidth} />
    </Svg>
  );
}

export function CodeIcon({ size = 17, color = colors.ink, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Polyline points="8.5 7 3.5 12 8.5 17" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
      <Polyline points="15.5 7 20.5 12 15.5 17" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function DatabaseIcon({ size = 14, color = colors.protein, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M4 7C4 4.8 7.6 3.5 12 3.5C16.4 3.5 20 4.8 20 7C20 9.2 16.4 10.5 12 10.5C7.6 10.5 4 9.2 4 7Z" stroke={color} strokeWidth={strokeWidth} />
      <Path d="M4 7V12C4 14.2 7.6 15.5 12 15.5C16.4 15.5 20 14.2 20 12V7" stroke={color} strokeWidth={strokeWidth} />
      <Path d="M4 12V17C4 19.2 7.6 20.5 12 20.5C16.4 20.5 20 19.2 20 17V12" stroke={color} strokeWidth={strokeWidth} />
    </Svg>
  );
}

export function ChatBubbleIcon({ size = 20, color = colors.ink, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M5 18.5L3.8 20.2C3.5 20.6 4 21.1 4.5 20.9L8.3 19.3C9.4 19.7 10.7 20 12 20C16.7 20 20.5 16.5 20.5 12C20.5 7.5 16.7 4 12 4C7.3 4 3.5 7.5 3.5 12C3.5 14.5 4.1 16.8 5 18.5Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d="M8.5 10.8H15.5M8.5 14H12.8" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

export function MicIcon({ size = 20, color = colors.ink, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={9} y={3.5} width={6} height={11} rx={3} stroke={color} strokeWidth={strokeWidth} />
      <Path
        d="M5.5 11.5C5.5 15.1 8.4 18 12 18C15.6 18 18.5 15.1 18.5 11.5"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
      <Line x1={12} y1={18} x2={12} y2={21} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      <Line x1={8.8} y1={21} x2={15.2} y2={21} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

export function SendIcon({ size = 18, color = '#FFFFFF', strokeWidth = 2.1 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M20.5 4.5L3.8 10.8C3.2 11 3.3 11.9 3.9 12.1L10.4 14L12.3 20.1C12.5 20.7 13.4 20.8 13.6 20.2L20.5 4.5Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Line x1={10.4} y1={14} x2={20.2} y2={4.8} stroke={color} strokeWidth={strokeWidth - 0.2} strokeLinecap="round" />
    </Svg>
  );
}

export function BrainIcon({ size = 16, color = colors.ink, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 5.5C12 4.1 10.9 3 9.5 3C8.2 3 7.1 3.9 7 5.2C5.3 5.5 4 7 4 8.8C4 9.7 4.3 10.5 4.9 11.1C4.3 11.8 4 12.7 4 13.7C4 15.6 5.4 17.2 7.2 17.5C7.4 19.1 8.8 20.3 10.4 20.3C11.3 20.3 12 19.6 12 18.7V5.5Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M12 5.5C12 4.1 13.1 3 14.5 3C15.8 3 16.9 3.9 17 5.2C18.7 5.5 20 7 20 8.8C20 9.7 19.7 10.5 19.1 11.1C19.7 11.8 20 12.7 20 13.7C20 15.6 18.6 17.2 16.8 17.5C16.6 19.1 15.2 20.3 13.6 20.3C12.7 20.3 12 19.6 12 18.7V5.5Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d="M8.5 9.5C9.2 10 9.8 10 10.5 9.5M13.5 14C14.2 13.5 14.8 13.5 15.5 14" stroke={color} strokeWidth={strokeWidth - 0.3} strokeLinecap="round" />
    </Svg>
  );
}

export function PencilIcon({ size = 18, color = colors.ink, strokeWidth = 1.9 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Line x1={14.5} y1={5.5} x2={18.5} y2={9.5} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}
