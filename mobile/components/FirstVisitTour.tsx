import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { useBrand } from '@/context/BrandContext';
import { colors, radius, spacing, typography } from '@/constants/theme';
import { useBottomInset } from '@/hooks/useBottomInset';

const NEW_ACCOUNT_MS = 60 * 24 * 60 * 60 * 1000;
const tourListeners = new Set<() => void>();
let replayUid: string | null = null;

function notifyTourListeners() {
  tourListeners.forEach((fn) => fn());
}

function tourKey(uid: string) {
  return `controlplus.tourSeen.${uid}`;
}

function isNewAccount(createdAt?: Date, authCreatedAt?: string | null) {
  const fromAuth = authCreatedAt ? new Date(authCreatedAt) : null;
  const created =
    createdAt && !Number.isNaN(createdAt.getTime())
      ? createdAt
      : fromAuth && !Number.isNaN(fromAuth.getTime())
        ? fromAuth
        : null;
  if (!created) return true;
  return Date.now() - created.getTime() <= NEW_ACCOUNT_MS;
}

type TourStep = {
  title: string;
  text: string;
  href?: string;
};

export function FirstVisitTour() {
  const { user, profile } = useAuth();
  const { limits, isBrandAdmin } = useBrand();
  const bottomInset = useBottomInset();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);

  const steps = useMemo(() => {
    const list: TourStep[] = [
      {
        title: 'Bienvenido a Control+',
        text: 'Acá vendés, controlás el stock y cerrás la caja. Te muestro para qué sirve cada parte.',
        href: '/(tabs)',
      },
      {
        title: 'Inicio',
        text: 'En Inicio ves las ventas de hoy, la recaudación del mes, el ticket promedio y el stock bajo.',
        href: '/(tabs)',
      },
      {
        title: 'Productos',
        text: 'Cargá lo que vendés: nombre, precio y stock. Cada venta descuenta unidades sola.',
        href: '/(tabs)/products',
      },
      {
        title: 'Nueva venta',
        text: 'Armá el ticket, elegí cómo te pagan y confirmá. La venta queda registrada.',
        href: '/(tabs)/sales',
      },
      {
        title: 'Caja',
        text: 'Anotá ingresos y egresos del día y cerrá la caja cuando termines.',
        href: '/(tabs)/caja',
      },
      {
        title: 'Historial',
        text: 'En Más, tocá Historial para ver ventas, caja y presupuestos anteriores.',
        href: '/(tabs)',
      },
    ];

    if (limits.presupuestos) {
      list.splice(4, 0, {
        title: 'Presupuesto',
        text: 'Armá un presupuesto y, si el cliente lo acepta, lo convertís en venta.',
        href: '/presupuesto',
      });
    }

    if (isBrandAdmin) {
      list.push({
        title: 'Administración',
        text: 'Desde Perfil, en Panel admin, configurás usuarios y los datos de tu marca.',
        href: '/(tabs)/profile',
      });
    }

    list.push({
      title: 'Listo para empezar',
      text: 'Usá la barra de abajo y el botón Más. Si querés ver esto de nuevo, está en Perfil.',
      href: '/(tabs)',
    });

    return list;
  }, [isBrandAdmin, limits.presupuestos]);

  useEffect(() => {
    let alive = true;
    async function maybeOpen() {
      if (!user || !profile) return;
      if (profile.role === 'super_admin' || profile.pendingApproval) return;
      const replay = replayUid === user.uid;
      if (!replay && !isNewAccount(profile.createdAt, user.metadata.creationTime)) return;
      const seen = await AsyncStorage.getItem(tourKey(user.uid));
      if (!alive) return;
      if (!replay && seen === '1') {
        setOpen(false);
        return;
      }
      setIndex(0);
      setOpen(true);
    }
    void maybeOpen();
    const onReplay = () => {
      void maybeOpen();
    };
    tourListeners.add(onReplay);
    return () => {
      alive = false;
      tourListeners.delete(onReplay);
    };
  }, [profile, user]);

  useEffect(() => {
    if (!open) return;
    const href = steps[index]?.href;
    if (href) router.push(href as never);
  }, [index, open, router, steps]);

  async function finish() {
    if (user) await AsyncStorage.setItem(tourKey(user.uid), '1');
    replayUid = null;
    setOpen(false);
    router.push('/(tabs)');
  }

  if (!open) return null;
  const step = steps[index] ?? steps[0];
  if (!step) return null;
  const last = index >= steps.length - 1;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => void finish()}>
      <View style={[styles.overlay, { paddingBottom: spacing.md + bottomInset }]}>
        <View style={styles.card}>
          <Text style={styles.progress}>
            {index + 1} / {steps.length}
          </Text>
          <Text style={styles.title}>{step.title}</Text>
          <Text style={styles.text}>{step.text}</Text>
          <View style={styles.actions}>
            <Pressable onPress={() => void finish()} style={styles.ghost}>
              <Text style={styles.ghostText}>Saltar</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                if (last) void finish();
                else setIndex((n) => n + 1);
              }}
              style={styles.primary}
            >
              <Text style={styles.primaryText}>{last ? 'Empezar' : 'Siguiente'}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.52)',
    justifyContent: 'flex-end',
    padding: spacing.md,
  },
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  progress: {
    ...typography.caption,
    fontFamily: 'Inter_600SemiBold',
    color: colors.primary,
    marginBottom: spacing.xs,
  },
  title: {
    ...typography.h3,
    fontFamily: 'Inter_700Bold',
    color: colors.text,
    marginBottom: spacing.sm,
  },
  text: {
    ...typography.body,
    fontFamily: 'Inter_400Regular',
    color: colors.textSecondary,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  ghost: {
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  ghostText: {
    fontFamily: 'Inter_600SemiBold',
    color: colors.textSecondary,
  },
  primary: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  primaryText: {
    fontFamily: 'Inter_600SemiBold',
    color: colors.white,
  },
});

export async function resetNativeTour(uid: string) {
  await AsyncStorage.removeItem(tourKey(uid));
  replayUid = uid;
  notifyTourListeners();
}
