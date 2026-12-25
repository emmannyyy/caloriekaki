import { useState } from 'react';
import { useWindowDimensions, type LayoutChangeEvent } from 'react-native';

/**
 * A page sheet starts below the top of the screen, which KeyboardAvoidingView can't see,
 * so its lowest button ends up under the keyboard. Put onLayout on the sheet's root.
 */
export function useSheetKeyboard() {
  const { height: windowHeight } = useWindowDimensions();
  const [sheetHeight, setSheetHeight] = useState(0);
  return {
    onLayout: (event: LayoutChangeEvent) => setSheetHeight(event.nativeEvent.layout.height),
    keyboardVerticalOffset: sheetHeight > 0 ? Math.max(0, windowHeight - sheetHeight) : 0,
  };
}
