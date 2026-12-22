import React, { useEffect, useState, type ReactNode } from 'react';
import { Image, type ImageStyle, type StyleProp } from 'react-native';

export interface MealPhotoProps {
  uri?: string;
  style?: StyleProp<ImageStyle>;
  /** Shown when there is no photo or its file is gone. */
  fallback?: ReactNode;
}

/** A meal photo that falls back cleanly; early versions kept photos in a cache iOS clears. */
export function MealPhoto({ uri, style, fallback = null }: MealPhotoProps) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [uri]);
  if (!uri || failed) return <>{fallback}</>;
  return <Image source={{ uri }} style={style} resizeMode="cover" onError={() => setFailed(true)} />;
}
