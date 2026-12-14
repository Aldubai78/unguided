// DateDials — three rolling dials (DD / MM / YYYY) for picking a date.
//
// Reusable across screens (PRs "Enter PR", EnterWorkout). A `size` prop
// scales rowH + well widths so each screen can dial in its own footprint
// (e.g. "sm" for the compact EnterWorkout form).
//
// Day/month use min=1 (00 is never a rest row) and WRAP (cyclic) — past 31 you
// get 1, past 1 you get 31. Year is BOUNDED (wrap=false) with rubber-band: no
// wrap, so it can never roll to garbage. Year max is currentYear+1, computed
// HERE at the call site — dialMath never reads the clock (Allen, 2026-12-14).
import React from "react";
import { View, StyleSheet } from "react-native";
import DialValue from "./DialValue";

// Year domain: 2000 .. currentYear+1. Dates past next year aren't useful for
// logging workouts/PRs, and a dynamic max means the "wall" never comes back in
// a future year (the old hardcoded 2099 did exactly that).
const YEAR_MIN = 2000;
const YEAR_MAX = new Date().getFullYear() + 1;

export type DateDialSize = "md" | "sm";

const SIZES = {
  md: { rowH: 34, dw: 52, yw: 72, gap: 14, label: 10 },
  sm: { rowH: 26, dw: 40, yw: 56, gap: 10, label: 9 },
} as const;

interface DateDialsProps {
  day: number;
  month: number;
  year: number;
  onDay: (v: number) => void;
  onMonth: (v: number) => void;
  onYear: (v: number) => void;
  size?: DateDialSize;
}

export function DateDials({ day, month, year, onDay, onMonth, onYear, size = "md" }: DateDialsProps) {
  const s = SIZES[size];
  return (
    <View style={[styles.row, { gap: s.gap }]}>
      <DialValue value={day} min={1} max={31} wrap onChange={onDay} label="Day" rowH={s.rowH} width={s.dw} />
      <DialValue value={month} min={1} max={12} wrap onChange={onMonth} label="Month" rowH={s.rowH} width={s.dw} />
      <DialValue
        value={year}
        min={YEAR_MIN}
        max={YEAR_MAX}
        wrap={false}
        onChange={onYear}
        label="Year"
        rowH={s.rowH}
        width={s.yw}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "center",
  },
});
