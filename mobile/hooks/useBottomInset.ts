import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** Alto de la barra del sistema. Si el inset llega en 0, Android igual reserva la botonera. */
export function useBottomInset() {
  const insets = useSafeAreaInsets();
  if (insets.bottom > 0) return insets.bottom;
  return Platform.OS === 'android' ? 48 : 0;
}
