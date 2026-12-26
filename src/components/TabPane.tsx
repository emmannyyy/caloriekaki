import React, { useContext, useRef, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { AppContext } from '../context/AppContext';
import { JourneyContext } from '../features/journey/look';
import { KakiMotion } from './kaki';

/** The latest value while `live`, and the last one seen while not. */
function useHeld<T>(value: T, live: boolean): T {
  const held = useRef(value);
  if (live) held.current = value;
  return held.current;
}

/**
 * One tab's screen. Screens stay mounted once visited, so a half-logged workout or a chat
 * isn't lost, but one that can't be seen is given nothing new and so doesn't redraw. Its own
 * state and timers carry on, and it catches up the moment it's shown.
 */
export function TabPane({ active, covered, children }: { active: boolean; covered: boolean; children: ReactNode }) {
  const app = useHeld(useContext(AppContext), active);
  const journey = useHeld(useContext(JourneyContext), active);
  // Under a sheet or the camera, opening and closing it shouldn't redraw the screen beneath.
  const screen = useHeld(children, active && !covered);
  return (
    <View
      style={[styles.pane, !active && styles.hidden]}
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
    >
      <KakiMotion.Provider value={active && !covered}>
        <AppContext.Provider value={app}>
          <JourneyContext.Provider value={journey}>{screen}</JourneyContext.Provider>
        </AppContext.Provider>
      </KakiMotion.Provider>
    </View>
  );
}

const styles = StyleSheet.create({
  pane: { flex: 1 },
  hidden: { display: 'none' },
});
