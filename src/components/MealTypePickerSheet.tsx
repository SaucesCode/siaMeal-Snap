import React from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { useSafeInsets } from '../hooks/useSafeInsets';
import Ionicons from '@expo/vector-icons/Ionicons';
import { MEAL_TYPES } from '../constants/mealTypes';
import { MealType } from '../types';
import { hapticFeedback } from '../utils/haptics';
import { palette, radius, space, type } from '../theme';
import { Tap } from './Tap';

interface MealTypePickerSheetProps {
  visible: boolean;
  value: MealType;
  onSelect: (mealType: MealType) => void;
  onClose: () => void;
}

/** Four-option meal picker sheet for Camera and Review so the chevron opens a real menu. */
export function MealTypePickerSheet({ visible, value, onSelect, onClose }: MealTypePickerSheetProps) {
  const insets = useSafeInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.wrap}>
        <Tap style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close meal picker" />
        <View style={[styles.sheet, { paddingBottom: Math.max(space[6], insets.bottom + space[3]) }]} accessibilityViewIsModal>
          <View style={styles.header}>
            <Text style={styles.title} accessibilityRole="header">
              Choose meal
            </Text>
            <Tap
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={({ pressed }) => [styles.close, pressed && styles.pressed]}
            >
              <Ionicons name="close" size={22} color={palette.text} />
            </Tap>
          </View>
          <View style={styles.list} accessibilityRole="radiogroup">
            {MEAL_TYPES.map((m) => {
              const selected = m.type === value;
              return (
                <Tap
                  key={m.type}
                  onPress={() => {
                    hapticFeedback.selection();
                    onSelect(m.type);
                    onClose();
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected, selected }}
                  style={({ pressed }) => [styles.option, selected && styles.optionOn, pressed && styles.pressed]}
                >
                  <Ionicons name={m.icon} size={20} color={selected ? palette.pointText : palette.textMuted} />
                  <Text style={[styles.optionLabel, selected && styles.optionLabelOn]}>{m.label}</Text>
                  {selected && <Ionicons name="checkmark" size={20} color={palette.pointText} />}
                </Tap>
              );
            })}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: palette.pointDeep, opacity: 0.6 },
  pressed: { opacity: 0.7 },
  sheet: {
    paddingHorizontal: space[4],
    paddingTop: space[4],
    borderTopLeftRadius: radius.hero,
    borderTopRightRadius: radius.hero,
    backgroundColor: palette.bg,
  },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: space[2] },
  title: { flex: 1, fontFamily: type.display, fontSize: type.size.section + 3, color: palette.text },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full },
  list: { gap: space[2] },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 54,
    paddingHorizontal: space[4],
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: palette.line,
    backgroundColor: palette.surface,
  },
  optionOn: { backgroundColor: palette.point, borderColor: palette.point },
  optionLabel: { flex: 1, fontFamily: type.bodyBold, fontSize: type.size.body, color: palette.text },
  optionLabelOn: { color: palette.pointText },
});
