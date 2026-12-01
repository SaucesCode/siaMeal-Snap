import React, { useEffect, useMemo, useState } from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Tap } from '../../components/Tap';
import { useSafeInsets } from '../../hooks/useSafeInsets';
import { getLocalDateString, getTodayString } from '../../utils/localDate';
import { hapticFeedback } from '../../utils/haptics';
import { palette, radius, space, type } from '../../theme';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface CalendarPickerSheetProps {
  visible: boolean;
  selectedDate: string; // YYYY-MM-DD
  onSelect: (date: string) => void;
  onClose: () => void;
}

function parseLocal(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

/** Month calendar bottom sheet for jumping to any past day in History. */
export function CalendarPickerSheet({ visible, selectedDate, onSelect, onClose }: CalendarPickerSheetProps) {
  const insets = useSafeInsets();
  const todayStr = getTodayString();
  const today = useMemo(() => parseLocal(todayStr), [todayStr]);

  const initial = parseLocal(selectedDate);
  const [viewYear, setViewYear] = useState(initial.getFullYear());
  const [viewMonth, setViewMonth] = useState(initial.getMonth());

  useEffect(() => {
    if (!visible) return;
    const d = parseLocal(selectedDate);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  }, [visible, selectedDate]);

  const atCurrentMonth = viewYear === today.getFullYear() && viewMonth === today.getMonth();

  const shiftMonth = (delta: number) => {
    hapticFeedback.selection();
    const next = new Date(viewYear, viewMonth + delta, 1);
    if (next.getFullYear() > today.getFullYear() || (next.getFullYear() === today.getFullYear() && next.getMonth() > today.getMonth())) {
      return;
    }
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const monthTitle = useMemo(
    () => new Date(viewYear, viewMonth, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
    [viewYear, viewMonth]
  );

  const cells = useMemo(() => {
    const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const list: Array<string | null> = Array.from({ length: firstWeekday }, () => null);
    for (let day = 1; day <= daysInMonth; day++) {
      list.push(getLocalDateString(new Date(viewYear, viewMonth, day)));
    }
    while (list.length % 7 !== 0) list.push(null);
    return list;
  }, [viewYear, viewMonth]);

  const choose = (dateStr: string) => {
    hapticFeedback.selection();
    onSelect(dateStr);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.wrap}>
        <Tap style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close calendar" />
        <View style={[styles.sheet, { paddingBottom: Math.max(space[6], insets.bottom + space[3]) }]} accessibilityViewIsModal>
          <View style={styles.header}>
            <Text style={styles.title} accessibilityRole="header">
              Pick a day
            </Text>
            <Tap
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close calendar"
              style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
            >
              <Ionicons name="close" size={22} color={palette.text} />
            </Tap>
          </View>

          <View style={styles.monthBar}>
            <Tap
              onPress={() => shiftMonth(-1)}
              accessibilityRole="button"
              accessibilityLabel="Previous month"
              style={({ pressed }) => [styles.monthArrow, pressed && styles.pressed]}
            >
              <Ionicons name="chevron-back" size={20} color={palette.text} />
            </Tap>
            <Text style={styles.monthLabel}>{monthTitle}</Text>
            <Tap
              onPress={() => shiftMonth(1)}
              disabled={atCurrentMonth}
              accessibilityRole="button"
              accessibilityLabel="Next month"
              accessibilityState={{ disabled: atCurrentMonth }}
              style={({ pressed }) => [styles.monthArrow, pressed && styles.pressed, atCurrentMonth && styles.disabled]}
            >
              <Ionicons name="chevron-forward" size={20} color={palette.text} />
            </Tap>
          </View>

          <View style={styles.weekdays}>
            {WEEKDAYS.map((w) => (
              <Text key={w} style={styles.weekday}>
                {w}
              </Text>
            ))}
          </View>

          <View style={styles.grid}>
            {cells.map((dateStr, i) => {
              if (!dateStr) return <View key={`blank-${i}`} style={styles.cell} />;
              const future = dateStr > todayStr;
              const isSelected = dateStr === selectedDate;
              const isToday = dateStr === todayStr;
              const dayNum = Number(dateStr.slice(8));
              const fullLabel = parseLocal(dateStr).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
              return (
                <View key={dateStr} style={styles.cell}>
                  <Tap
                    onPress={() => choose(dateStr)}
                    disabled={future}
                    accessibilityRole="button"
                    accessibilityLabel={isToday ? `${fullLabel}, today` : fullLabel}
                    accessibilityState={{ selected: isSelected, disabled: future }}
                    style={({ pressed }) => [
                      styles.day,
                      isToday && !isSelected && styles.dayToday,
                      isSelected && styles.daySelected,
                      future && styles.dayFuture,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.dayText, isSelected && styles.dayTextSelected, future && styles.dayTextFuture]}>
                      {dayNum}
                    </Text>
                  </Tap>
                </View>
              );
            })}
          </View>

          {selectedDate !== todayStr && (
            <Tap
              onPress={() => choose(todayStr)}
              accessibilityRole="button"
              style={({ pressed }) => [styles.todayBtn, pressed && styles.pressed]}
            >
              <Text style={styles.todayBtnText}>Jump to today</Text>
            </Tap>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: palette.pointDeep, opacity: 0.6 },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.35 },
  sheet: {
    paddingHorizontal: space[4],
    paddingTop: space[4],
    borderTopLeftRadius: radius.hero,
    borderTopRightRadius: radius.hero,
    backgroundColor: palette.bg,
  },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: space[2] },
  title: { flex: 1, fontFamily: type.display, fontSize: type.size.section + 3, color: palette.text },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full },
  monthBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space[3] },
  monthArrow: {
    width: 44,
    height: 44,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.line,
  },
  monthLabel: { fontFamily: type.displayBold, fontSize: type.size.section, color: palette.text },
  weekdays: { flexDirection: 'row', marginBottom: space[1] },
  weekday: { flex: 1, textAlign: 'center', fontFamily: type.bodySemibold, fontSize: type.size.caption, color: palette.textMuted },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '14.2857%', alignItems: 'center', paddingVertical: 2 },
  day: {
    width: 44,
    height: 44,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayToday: { borderWidth: 1.5, borderColor: palette.leafOnLight },
  daySelected: { backgroundColor: palette.point },
  dayFuture: { opacity: 0.35 },
  dayText: { fontFamily: type.bodyBold, fontSize: type.size.secondary, color: palette.text, fontVariant: ['tabular-nums'] },
  dayTextSelected: { color: palette.pointText },
  dayTextFuture: { color: palette.textMuted },
  todayBtn: {
    minHeight: 48,
    marginTop: space[3],
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.line,
  },
  todayBtnText: { fontFamily: type.bodyBold, fontSize: type.size.secondary, color: palette.text },
});
