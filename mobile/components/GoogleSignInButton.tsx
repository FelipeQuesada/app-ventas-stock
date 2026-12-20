import { useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import * as Google from 'expo-auth-session/providers/google';
import * as WebBrowser from 'expo-web-browser';
import { Button } from '@/components/ui/Button';
import { getAuthErrorMessage, signInWithGoogleIdToken } from '@/services/auth';
import { useAuth } from '@/context/AuthContext';

WebBrowser.maybeCompleteAuthSession();

const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '';
const androidClientId = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID ?? '';

export function GoogleSignInButton() {
  const { refreshProfile } = useAuth();
  const [loading, setLoading] = useState(false);
  const handledToken = useRef<string | null>(null);
  const [request, response, promptAsync] = Google.useIdTokenAuthRequest({
    webClientId: webClientId || undefined,
    androidClientId: androidClientId || webClientId || undefined,
    selectAccount: true,
  });

  useEffect(() => {
    if (response?.type !== 'success') {
      if (response?.type === 'error') {
        Alert.alert('Error', 'No se pudo entrar con Google.');
      }
      setLoading(false);
      return;
    }
    const idToken = response.params.id_token;
    if (!idToken) {
      setLoading(false);
      Alert.alert('Error', 'Google no devolvió la sesión.');
      return;
    }
    if (handledToken.current === idToken) return;
    handledToken.current = idToken;
    void signInWithGoogleIdToken(idToken)
      .then(() => refreshProfile())
      .catch((error) => Alert.alert('Error', getAuthErrorMessage(error)))
      .finally(() => setLoading(false));
  }, [refreshProfile, response]);

  return (
    <Button
      title="Continuar con Google"
      variant="outline"
      loading={loading}
      disabled={!request}
      onPress={() => {
        if (!webClientId) {
          Alert.alert('Google', 'El ingreso con Google todavía no está configurado en esta app.');
          return;
        }
        setLoading(true);
        void promptAsync().catch(() => {
          setLoading(false);
          Alert.alert('Error', 'No se pudo abrir Google.');
        });
      }}
    />
  );
}
