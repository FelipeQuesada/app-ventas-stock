import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { format, startOfMonth } from 'date-fns';
import { es } from 'date-fns/locale';
import { colors, radius, spacing, typography } from '@/constants/theme';
import { useBottomInset } from '@/hooks/useBottomInset';

interface MonthPickerFieldProps {
  value: Date;
  onChange: (date: Date) => void;
  maximumDate?: Date;
  label?: string;
}

const MONTHS = Array.from({ length: 12 }, (_, index) => index);

export function MonthPickerField({
  value,
  onChange,
  maximumDate = new Date(),
  label = 'Mes',
}: MonthPickerFieldProps) {
  const bottomInset = useBottomInset();
  const [open, setOpen] = useState(false);
  const [visibleYear, setVisibleYear] = useState(value.getFullYear());
  const monthLabel = format(value, 'MMMM yyyy', { locale: es });

  function openPicker() {
    setVisibleYear(value.getFullYear());
    setOpen(true);
  }

  function monthDisabled(monthIndex: number) {
    const candidate = startOfMonth(new Date(visibleYear, monthIndex, 1));
    const max = startOfMonth(maximumDate);
    return candidate.getTime() > max.getTime();
  }

  return (
    <>
      <TouchableOpacity style={styles.trigger} onPress={openPicker} activeOpacity={0.85}>
        <View style={styles.icon}>
          <MaterialIcons name="calendar-month" size={20} color={colors.accent} />
        </View>
        <View style={styles.triggerText}>
          <Text style={styles.kicker}>{label}</Text>
          <Text style={styles.value}>{monthLabel}</Text>
        </View>
        <MaterialIcons name="keyboard-arrow-down" size={24} color={colors.textSecondary} />
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.overlay} onPress={() => setOpen(false)}>
          <Pressable
            style={[styles.sheet, { paddingBottom: Math.max(bottomInset, spacing.lg) }]}
            onPress={(event) => event.stopPropagation()}
          >
            <View style={styles.handle} />
            <View style={styles.header}>
              <Text style={styles.year}>{visibleYear}</Text>
              <View style={styles.nav}>
                <TouchableOpacity style={styles.navBtn} onPress={() => setVisibleYear((year) => year - 1)}>
                  <MaterialIcons name="chevron-left" size={22} color={colors.accent} />
                </TouchableOpacity>
                <TouchableOpacity style={styles.navBtn} onPress={() => setVisibleYear((year) => year + 1)}>
                  <MaterialIcons name="chevron-right" size={22} color={colors.accent} />
                </TouchableOpacity>
              </View>
            </View>
            <View style={styles.grid}>
              {MONTHS.map((monthIndex) => {
                const selected = value.getFullYear() === visibleYear && value.getMonth() === monthIndex;
                const disabled = monthDisabled(monthIndex);
                return (
                  <TouchableOpacity
                    key={monthIndex}
                    style={[styles.monthBtn, selected && styles.monthBtnSelected, disabled && styles.monthBtnDisabled]}
                    disabled={disabled}
                    onPress={() => {
                      onChange(startOfMonth(new Date(visibleYear, monthIndex, 1)));
                      setOpen(false);
                    }}
                  >
                    <Text style={[styles.monthText, selected && styles.monthTextSelected]}>
                      {format(new Date(visibleYear, monthIndex, 1), 'MMM', { locale: es })}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.sm + 2,
    marginBottom: spacing.md,
    flex: 1,
  },
  icon: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: 'rgba(37, 99, 235, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  triggerText: {
    flex: 1,
  },
  kicker: {
    ...typography.caption,
    fontFamily: 'Inter_500Medium',
    color: colors.textMuted,
  },
  value: {
    ...typography.bodySmall,
    fontFamily: 'Inter_600SemiBold',
    color: colors.text,
    textTransform: 'capitalize',
  },
  overlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  handle: {
    alignSelf: 'center',
    width: 42,
    height: 4,
    borderRadius: 999,
    backgroundColor: colors.border,
    marginBottom: spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  year: {
    ...typography.h3,
    fontFamily: 'Inter_600SemiBold',
    color: colors.text,
  },
  nav: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  navBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: 'rgba(37, 99, 235, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  monthBtn: {
    width: '30%',
    flexGrow: 1,
    minHeight: 46,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  monthBtnSelected: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  monthBtnDisabled: {
    opacity: 0.4,
  },
  monthText: {
    ...typography.label,
    fontFamily: 'Inter_600SemiBold',
    color: colors.text,
    textTransform: 'capitalize',
  },
  monthTextSelected: {
    color: colors.white,
  },
});
