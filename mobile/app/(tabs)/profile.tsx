import React, { useState } from 'react';
import { resetNativeTour } from '@/components/FirstVisitTour';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import { useRouter } from 'expo-router';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useAuth } from '@/context/AuthContext';
import { useBrand } from '@/context/BrandContext';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { SelectField } from '@/components/ui/SelectField';
import { signOutUser, changeUserPassword } from '@/services/auth';
import { showAlert, showConfirm } from '@/utils/alert';
import { colors, spacing, typography, radius } from '@/constants/theme';

export default function ProfileScreen() {
  const { user, profile } = useAuth();
  const { brand, branches, activeBranchId, setBranch, isBrandAdmin, isSuperAdmin, limits, exitBrand } = useBrand();
  const router = useRouter();
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [historialOpen, setHistorialOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogout = async () => {
    const confirmed = await showConfirm('Cerrar sesión', '¿Estás seguro?', 'Cerrar sesión');
    if (!confirmed) return;

    setLoggingOut(true);
    try {
      await signOutUser();
      router.replace('/(auth)/login');
    } catch (error) {
      showAlert('Error', error instanceof Error ? error.message : 'No se pudo cerrar sesión');
    } finally {
      setLoggingOut(false);
    }
  };

  const handleChangePassword = async () => {
    if (newPassword.length < 6) {
      showAlert('Error', 'La contraseña debe tener al menos 6 caracteres');
      return;
    }
    if (newPassword !== confirmPassword) {
      showAlert('Error', 'Las contraseñas no coinciden');
      return;
    }
    setLoading(true);
    try {
      await changeUserPassword(newPassword);
      showAlert('Listo', 'Contraseña actualizada');
      setShowPasswordForm(false);
      setNewPassword('');
      setConfirmPassword('');
    } catch {
      showAlert(
        'Error',
        'No se pudo cambiar la contraseña. Volvé a iniciar sesión e intentá de nuevo.'
      );
    } finally {
      setLoading(false);
    }
  };

  const roleLabel =
    profile?.role === 'owner'
      ? 'Dueño'
      : profile?.role === 'admin'
        ? 'Administrador'
        : profile?.role === 'super_admin'
          ? 'Super admin'
          : 'Empleado';

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>
          {profile?.name?.charAt(0)?.toUpperCase() ?? 'U'}
        </Text>
      </View>
      <Text style={styles.name}>{profile?.name ?? 'Usuario'}</Text>
      <Text style={styles.email}>{user?.email}</Text>
      <View style={styles.roleBadge}>
        <Text style={styles.roleText}>{roleLabel}</Text>
      </View>
      {brand ? (
        <Text style={styles.brandLine}>
          {brand.name} · Plan {brand.planId}
        </Text>
      ) : null}

      <Card style={styles.section}>
        <Text style={styles.sectionTitle}>Datos del usuario</Text>
        <InfoRow icon="person" label="Nombre" value={profile?.name ?? '-'} />
        <InfoRow icon="email" label="Email" value={user?.email ?? '-'} />
        <InfoRow icon="badge" label="Rol" value={roleLabel} />
        <InfoRow icon="store" label="Marca" value={brand?.name ?? '-'} />
        {branches.length > 1 ? (
          <View style={{ marginTop: spacing.sm }}>
            <SelectField
              label="Sucursal"
              value={branches.find((b) => b.id === activeBranchId)?.name || branches[0]?.name || ''}
              options={branches.map((b) => b.name)}
              onChange={(name) => {
                const next = branches.find((b) => b.name === name);
                if (next) setBranch(next.id);
              }}
            />
          </View>
        ) : null}
      </Card>

      <Card style={styles.section}>
        <Text style={styles.sectionTitle}>Accesos</Text>
        <MenuItem
          icon="lock"
          label="Cambiar contraseña"
          onPress={() => setShowPasswordForm(!showPasswordForm)}
        />
        <MenuItem icon="warehouse" label="Control de stock" onPress={() => router.push('/stock')} />
        <MenuItem icon="people" label="Clientes" onPress={() => router.push('/customers')} />
        {limits.presupuestos ? (
          <MenuItem icon="request-quote" label="Presupuesto" onPress={() => router.push('/presupuesto')} />
        ) : null}
        <MenuItem
          icon="history"
          label="Historial"
          onPress={() => setHistorialOpen((v) => !v)}
        />
        {historialOpen ? (
          <>
            {limits.presupuestos ? (
              <MenuItem
                icon="list-alt"
                label="Historial presupuestos"
                onPress={() => router.push('/presupuesto-list')}
              />
            ) : null}
            <MenuItem icon="receipt-long" label="Historial ventas" onPress={() => router.push('/sales-list')} />
            <MenuItem
              icon="account-balance-wallet"
              label="Historial caja"
              onPress={() => router.push('/caja-list')}
            />
          </>
        ) : null}
        {limits.flex ? (
          <MenuItem icon="local-shipping" label="Flex" onPress={() => router.push('/flex')} />
        ) : null}
        {limits.statistics && isBrandAdmin ? (
          <MenuItem
            icon="bar-chart"
            label="Estadísticas"
            onPress={() => router.push('/(tabs)/statistics')}
          />
        ) : null}
      </Card>

      {isBrandAdmin ? (
        <Card style={styles.section}>
          <Text style={styles.sectionTitle}>Panel admin</Text>
          <MenuItem
            icon="admin-panel-settings"
            label="Abrir panel admin"
            onPress={() => router.push('/admin')}
          />
          <MenuItem
            icon="receipt-long"
            label="Ventas con factura"
            onPress={() => router.push('/admin-invoices')}
          />
          <MenuItem
            icon="store"
            label="Sucursales"
            onPress={() => router.push('/admin-branches')}
          />
          <MenuItem
            icon="storefront"
            label="Mi marca"
            onPress={() => router.push('/brand-settings')}
          />
          <MenuItem
            icon="people"
            label="Usuarios y auditoría"
            onPress={() => router.push('/users')}
          />
        </Card>
      ) : null}

      {isSuperAdmin ? (
        <Card style={styles.section}>
          <Text style={styles.sectionTitle}>Plataforma</Text>
          <MenuItem
            icon="apartment"
            label="Volver al panel de plataforma"
            onPress={() => {
              void exitBrand().then(() => router.replace('/platform'));
            }}
          />
        </Card>
      ) : null}

      {showPasswordForm && (
        <Card style={styles.section}>
          <Input
            label="Nueva contraseña"
            value={newPassword}
            onChangeText={setNewPassword}
            secureTextEntry
            placeholder="Mínimo 6 caracteres"
          />
          <Input
            label="Confirmar contraseña"
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            secureTextEntry
          />
          <Button title="Guardar contraseña" onPress={handleChangePassword} loading={loading} />
        </Card>
      )}

      {user && profile?.role !== 'super_admin' ? (
        <Button
          title="Ver tutorial de nuevo"
          variant="outline"
          onPress={() => {
            void resetNativeTour(user.uid);
          }}
          style={{ width: '100%', marginBottom: spacing.md }}
        />
      ) : null}

      <Button
        title="Cerrar sesión"
        onPress={() => void handleLogout()}
        variant="outline"
        loading={loggingOut}
        style={styles.logoutButton}
        textStyle={{ color: colors.danger }}
      />
    </ScrollView>
  );
}

function InfoRow({
  icon,
  label,
  value,
}: {
  icon: keyof typeof MaterialIcons.glyphMap;
  label: string;
  value: string;
}) {
  return (
    <View style={styles.infoRow}>
      <MaterialIcons name={icon} size={20} color={colors.textSecondary} />
      <View style={styles.infoContent}>
        <Text style={styles.infoLabel}>{label}</Text>
        <Text style={styles.infoValue}>{value}</Text>
      </View>
    </View>
  );
}

function MenuItem({
  icon,
  label,
  onPress,
}: {
  icon: keyof typeof MaterialIcons.glyphMap;
  label: string;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity style={styles.menuItem} onPress={onPress}>
      <MaterialIcons name={icon} size={22} color={colors.primary} />
      <Text style={styles.menuLabel}>{label}</Text>
      <MaterialIcons name="chevron-right" size={22} color={colors.textMuted} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.md,
    alignItems: 'center',
    paddingBottom: spacing.xxl,
  },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  avatarText: {
    fontSize: 32,
    fontFamily: 'Inter_700Bold',
    color: colors.white,
  },
  name: {
    ...typography.h2,
    fontFamily: 'Inter_700Bold',
    color: colors.text,
  },
  email: {
    ...typography.body,
    fontFamily: 'Inter_400Regular',
    color: colors.textSecondary,
    marginTop: spacing.xs,
  },
  brandLine: {
    ...typography.caption,
    fontFamily: 'Inter_500Medium',
    color: colors.accent,
    textAlign: 'center',
    marginTop: spacing.sm,
  },
  roleBadge: {
    backgroundColor: colors.primary + '15',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    marginTop: spacing.sm,
    marginBottom: spacing.lg,
  },
  roleText: {
    ...typography.caption,
    fontFamily: 'Inter_600SemiBold',
    color: colors.primary,
  },
  section: {
    width: '100%',
    marginBottom: spacing.md,
  },
  sectionTitle: {
    ...typography.h3,
    fontFamily: 'Inter_600SemiBold',
    color: colors.text,
    marginBottom: spacing.md,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  infoContent: {
    flex: 1,
  },
  infoLabel: {
    ...typography.caption,
    fontFamily: 'Inter_400Regular',
    color: colors.textMuted,
  },
  infoValue: {
    ...typography.body,
    fontFamily: 'Inter_500Medium',
    color: colors.text,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  menuLabel: {
    ...typography.body,
    fontFamily: 'Inter_500Medium',
    color: colors.text,
    flex: 1,
  },
  logoutButton: {
    width: '100%',
    marginTop: spacing.md,
    borderColor: colors.danger,
  },
});
