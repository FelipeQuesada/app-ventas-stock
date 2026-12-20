import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { colors, radius, spacing, typography } from '@/constants/theme';

const LINKS = [
  { href: '/platform', label: 'Marcas' },
  { href: '/platform/stats', label: 'Estadísticas' },
  { href: '/platform/clients', label: 'Clientes' },
  { href: '/platform/admins', label: 'Super admins' },
] as const;

export function PlatformNav() {
  const router = useRouter();
  const pathname = usePathname();

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
    >
      {LINKS.map((link) => {
        const active = pathname === link.href;
        return (
          <Pressable
            key={link.href}
            onPress={() => router.push(link.href)}
            style={[styles.chip, active && styles.chipActive]}
          >
            <Text style={[styles.chipText, active && styles.chipTextActive]}>{link.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: {
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    ...typography.caption,
    fontFamily: 'Inter_600SemiBold',
    color: colors.text,
  },
  chipTextActive: {
    color: colors.white,
  },
});
