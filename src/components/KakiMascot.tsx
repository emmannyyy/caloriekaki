import { Image } from 'react-native';

export interface KakiMascotProps {
  size: number;
  /** Head only, for avatars. */
  face?: boolean;
}

/** Kaki, the coach. One character with one look, so it always means "your coach is talking". */
export function KakiMascot({ size, face = false }: KakiMascotProps) {
  return (
    <Image
      source={face ? require('../../assets/mascots/kaki_face.png') : require('../../assets/mascots/kaki.png')}
      style={{ width: size, height: size }}
      resizeMode="contain"
      accessible={false}
      accessibilityIgnoresInvertColors
    />
  );
}
