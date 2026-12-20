import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { isSuperAdminEmail } from '@advance-coat/shared';
import { PlatformNav } from '@/components/PlatformNav';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { LoadingScreen } from '@/components/ui/EmptyState';
import { useAuth } from '@/context/AuthContext';
import {
  demotePlatformSuperAdmin,
  getCallableErrorMessage,
  listPlatformSuperAdmins,
  promotePlatformSuperAdmin,
  type PlatformSuperAdmin,
} from '@/services/billing';
import { showAlert, showConfirm } from '@/utils/alert';
import { colors, spacing, typography } from '@/constants/theme';

export default function PlatformAdminsScreen() {
  const { profile } = useAuth();
  const canManage = isSuperAdminEmail(profile?.email);
  const [admins, setAdmins] = useState<PlatformSuperAdmin[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [actingUid, setActingUid] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setAdmins(await listPlatformSuperAdmins());
    } catch (err) {
      showAlert('Error', getCallableErrorMessage(err, 'No se pudieron cargar los super admins'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  async function handlePromote() {
    if (!name.trim() || !email.trim() || password.length < 6) {
      showAlert('Error', 'Completá nombre, email y una contraseña de al menos 6 caracteres');
      return;
    }
    setSaving(true);
    try {
      await promotePlatformSuperAdmin({ name, email, password });
      showAlert('Listo', `${email.trim().toLowerCase()} ya puede entrar como super admin.`);
      setName('');
      setEmail('');
      setPassword('');
      await load();
    } catch (err) {
      showAlert('Error', getCallableErrorMessage(err, 'No se pudo agregar el super admin'));
    } finally {
      setSaving(false);
    }
  }

  async function handleDemote(admin: PlatformSuperAdmin) {
    const ok = await showConfirm('Quitar super admin', `¿Sacar a ${admin.email} como super admin?`, 'Quitar');
    if (!ok) return;
    setActingUid(admin.uid);
    try {
      await demotePlatformSuperAdmin(admin.uid);
      await load();
    } catch (err) {
      showAlert('Error', getCallableErrorMessage(err, 'No se pudo quitar el super admin'));
    } finally {
      setActingUid(null);
    }
  }

  if (loading && admins.length === 0) return <LoadingScreen />;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <PlatformNav />
      {canManage ? (
        <Card style={styles.card}>
          <Text style={styles.title}>Crear super admin</Text>
          <Input label="Nombre" value={name} onChangeText={setName} />
          <Input
            label="Email"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
          />
          <Input label="Contraseña" value={password} onChangeText={setPassword} secureTextEntry />
          <Button title="Crear super admin" onPress={() => void handlePromote()} loading={saving} />
        </Card>
      ) : (
        <Card style={styles.card}>
          <Text style={styles.meta}>
            Podés ver quiénes son super admin. Solo la cuenta principal puede agregar o quitar.
          </Text>
        </Card>
      )}

      {admins.map((admin) => {
        const isRoot = isSuperAdminEmail(admin.email);
        const isSelf = admin.uid === profile?.uid;
        return (
          <Card key={admin.uid} style={styles.card}>
            <Text style={styles.name}>{admin.name}</Text>
            <Text style={styles.meta}>{admin.email}</Text>
            <Text style={styles.meta}>{admin.active ? 'Activo' : 'Inactivo'}</Text>
            {canManage && !isRoot && !isSelf ? (
              <Button
                title="Quitar"
                variant="danger"
                size="sm"
                loading={actingUid === admin.uid}
                onPress={() => void handleDemote(admin)}
                style={{ marginTop: spacing.sm, alignSelf: 'flex-start' }}
              />
            ) : (
              <Text style={styles.meta}>{isRoot ? 'Cuenta principal' : isSelf ? 'Vos' : ''}</Text>
            )}
          </Card>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  card: { marginTop: spacing.sm },
  title: { ...typography.h3, fontFamily: 'Inter_600SemiBold', color: colors.text, marginBottom: spacing.sm },
  name: { ...typography.h3, fontFamily: 'Inter_600SemiBold', color: colors.text },
  meta: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
});
