import React, { useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  startOfMonth,
  startOfWeek,
  subMonths,
} from 'date-fns';
import { es } from 'date-fns/locale';
import { formatShortDate } from '@/utils/format';
import { colors, radius, spacing, typography } from '@/constants/theme';
import { useBottomInset } from '@/hooks/useBottomInset';

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

interface DatePickerFieldProps {
  value: Date;
  onChange: (date: Date) => void;
  maximumDate?: Date;
  label?: string;
}

function dayKey(date: Date) {
  return format(date, 'yyyy-MM-dd');
}

function withTime(day: Date, source: Date) {
  const next = new Date(day);
  next.setHours(source.getHours(), source.getMinutes(), source.getSeconds(), source.getMilliseconds());
  return next;
}

export function DatePickerField({
  value,
  onChange,
  maximumDate = new Date(),
  label = 'Fecha',
}: DatePickerFieldProps) {
  const bottomInset = useBottomInset();
  const [open, setOpen] = useState(false);
  const [visibleMonth, setVisibleMonth] = useState(() => startOfMonth(value));

  const calendarDays = useMemo(() => {
    const gridStart = startOfWeek(startOfMonth(visibleMonth), { weekStartsOn: 1 });
    const gridEnd = endOfWeek(endOfMonth(visibleMonth), { weekStartsOn: 1 });
    return eachDayOfInterval({ start: gridStart, end: gridEnd });
  }, [visibleMonth]);

  const maxKey = dayKey(maximumDate);
  const todayAllowed = dayKey(new Date()) <= maxKey;

  function openPicker() {
    setVisibleMonth(startOfMonth(value));
    setOpen(true);
  }

  function pick(day: Date) {
    if (dayKey(day) > maxKey) return;
    onChange(withTime(day, value));
    setOpen(false);
  }

  return (
    <>
      <TouchableOpacity style={styles.trigger} onPress={openPicker} activeOpacity={0.85}>
        <View style={styles.icon}>
          <MaterialIcons name="event" size={20} color={colors.accent} />
        </View>
        <View style={styles.triggerText}>
          <Text style={styles.kicker}>{label}</Text>
          <Text style={styles.value}>{formatShortDate(value)}</Text>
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
              <Text style={styles.monthTitle}>
                {format(visibleMonth, 'MMMM yyyy', { locale: es })}
              </Text>
              <View style={styles.nav}>
                <TouchableOpacity
                  style={styles.navBtn}
                  onPress={() => setVisibleMonth((month) => subMonths(month, 1))}
                >
                  <MaterialIcons name="chevron-left" size={22} color={colors.accent} />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.navBtn}
                  onPress={() => setVisibleMonth((month) => addMonths(month, 1))}
                >
                  <MaterialIcons name="chevron-right" size={22} color={colors.accent} />
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.weekRow}>
              {WEEKDAYS.map((day) => (
                <Text key={day} style={styles.weekday}>
                  {day}
                </Text>
              ))}
            </View>

            <View style={styles.days}>
              {calendarDays.map((day) => {
                const inMonth = isSameMonth(day, visibleMonth);
                const selected = isSameDay(day, value);
                const today = isSameDay(day, new Date());
                const disabled = dayKey(day) > maxKey;
                return (
                  <TouchableOpacity
                    key={day.toISOString()}
                    style={styles.dayCell}
                    disabled={disabled}
                    onPress={() => pick(day)}
                  >
                    <View
                      style={[
                        styles.dayInner,
                        selected && styles.daySelected,
                        !selected && today && styles.dayToday,
                      ]}
                    >
                      <Text
                        style={[
                          styles.dayText,
                          !inMonth && styles.dayOutside,
                          selected && styles.daySelectedText,
                          disabled && styles.dayDisabled,
                        ]}
                      >
                        {format(day, 'd')}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.actions}>
              <TouchableOpacity
                style={[styles.actionBtn, styles.actionGhost, !todayAllowed && styles.actionDisabled]}
                disabled={!todayAllowed}
                onPress={() => pick(new Date())}
              >
                <Text style={styles.actionGhostText}>Hoy</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.actionBtn, styles.actionPrimary]} onPress={() => setOpen(false)}>
                <Text style={styles.actionPrimaryText}>Listo</Text>
              </TouchableOpacity>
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
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  icon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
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
    ...typography.body,
    fontFamily: 'Inter_600SemiBold',
    color: colors.text,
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
    marginBottom: spacing.sm,
  },
  monthTitle: {
    ...typography.h3,
    fontFamily: 'Inter_600SemiBold',
    color: colors.text,
    textTransform: 'capitalize',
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
  weekRow: {
    flexDirection: 'row',
    marginBottom: spacing.xs,
  },
  weekday: {
    width: '14.285%',
    textAlign: 'center',
    ...typography.caption,
    fontFamily: 'Inter_500Medium',
    color: colors.textSecondary,
  },
  days: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.285%',
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayInner: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  daySelected: {
    backgroundColor: colors.accent,
  },
  dayToday: {
    borderWidth: 1.5,
    borderColor: colors.accent,
  },
  dayText: {
    ...typography.bodySmall,
    fontFamily: 'Inter_500Medium',
    color: colors.text,
  },
  dayOutside: {
    color: colors.textMuted,
  },
  daySelectedText: {
    color: colors.white,
    fontFamily: 'Inter_700Bold',
  },
  dayDisabled: {
    color: colors.border,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  actionBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionGhost: {
    backgroundColor: colors.background,
  },
  actionGhostText: {
    ...typography.label,
    fontFamily: 'Inter_600SemiBold',
    color: colors.text,
  },
  actionPrimary: {
    backgroundColor: colors.accent,
  },
  actionPrimaryText: {
    ...typography.label,
    fontFamily: 'Inter_600SemiBold',
    color: colors.white,
  },
  actionDisabled: {
    opacity: 0.45,
  },
});
