import { useMemo, useState } from 'react';
import {
  ActivityIndicator, Alert, Platform, Pressable, ScrollView, Share, StyleSheet, Text, View, useWindowDimensions,
} from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { User } from 'firebase/auth';
import {
  calendarRange, CHURCH_TIME_ZONE, churchDateKey, dateForKey, isCalendarRange, occurrenceDays,
  shiftCalendarDay, shiftCalendarMonth, weekdayForKey,
  type CalendarOccurrence, type CalendarView, type DateRange,
} from '../src/lib/calendar/mobileCalendar';
import { origin } from './hub';
import { useHubData } from './useHubData';

type CalendarColors = Record<'background' | 'surface' | 'text' | 'secondary' | 'line' | 'accent' | 'accentSoft' | 'onAccent', string>;
type Selection = { view: CalendarView; anchor: string; day: string };
type CalendarResponse = { range: DateRange; items?: CalendarOccurrence[]; days?: Record<string, number> };

const views = [
  { id: 'threeDays', label: '3 days' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'year', label: 'Year' },
] as const;
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const longDay = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const monthTitle = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' });
const eventTime = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: CHURCH_TIME_ZONE });
const emptyEvents: CalendarOccurrence[] = [];

export function initialCalendarSelection(): Selection {
  const today = churchDateKey(Date.now());
  return { view: 'month', anchor: today, day: today };
}

function datesInRange({ from, to }: DateRange): string[] {
  const days: string[] = [];
  for (let day = from; day < to; day = shiftCalendarDay(day, 1)) days.push(day);
  return days;
}

function monthCells(firstDay: string, fixedHeight = false): (string | null)[] {
  const offset = weekdayForKey(firstDay);
  const days = Number(shiftCalendarDay(shiftCalendarMonth(firstDay, 1), -1).slice(8));
  const length = fixedHeight ? 42 : Math.ceil((offset + days) / 7) * 7;
  return Array.from({ length }, (_, index) => {
    const day = shiftCalendarDay(firstDay, index - offset);
    return day.slice(0, 7) === firstDay.slice(0, 7) ? day : null;
  });
}

function calendarRows<T>(cells: T[], columns: number): T[][] {
  return Array.from({ length: Math.ceil(cells.length / columns) }, (_, row) => {
    const start = row * columns;
    return cells.slice(start, start + columns);
  });
}

function periodTitle(view: CalendarView, range: DateRange) {
  if (view === 'upcoming') return 'Upcoming events';
  if (view === 'year') return range.from.slice(0, 4);
  if (view === 'month') return monthTitle.format(dateForKey(range.from));
  const last = shiftCalendarDay(range.to, -1);
  const firstText = shortDate.format(dateForKey(range.from));
  const lastText = last.slice(0, 7) === range.from.slice(0, 7) ? String(Number(last.slice(8))) : shortDate.format(dateForKey(last));
  const firstYear = range.from.slice(0, 4);
  const lastYear = last.slice(0, 4);
  if (firstYear !== lastYear) return `${firstText}, ${firstYear} – ${lastText}, ${lastYear}`;
  return `${firstText}–${lastText}, ${lastYear}`;
}

function adjacentAnchor(view: CalendarView, range: DateRange, direction: -1 | 1): string {
  if (view === 'year') return shiftCalendarMonth(range.from, direction * 12);
  if (view === 'month') return shiftCalendarMonth(range.from, direction);
  return shiftCalendarDay(range.from, direction * (view === 'week' ? 7 : 3));
}

function CalendarButton({ label, colors, onPress, selected, icon, disabled }: {
  label: string;
  colors: CalendarColors;
  onPress: () => void;
  selected?: boolean;
  icon?: 'chevron-left' | 'chevron-right';
  disabled?: boolean;
}) {
  const centered = Boolean(icon) || selected !== undefined;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled, selected }}
    onPress={onPress} disabled={disabled} style={({ pressed }) => [
      styles.control, centered ? styles.centeredControl : styles.textControl,
      selected && { backgroundColor: colors.accent },
      (pressed || disabled) && styles.faded,
    ]}>
    {icon ? <MaterialCommunityIcons name={icon} size={25} color={colors.accent} accessible={false} />
      : <Text style={[styles.controlText, centered && styles.centeredText, { color: selected ? colors.onAccent : colors.accent }]}>{label}</Text>}
  </Pressable>;
}

function CalendarDay({ day, today, selected, count, preview, colors, onPress }: {
  day: string;
  today: string;
  selected: boolean;
  count: number;
  preview?: CalendarOccurrence[];
  colors: CalendarColors;
  onPress: () => void;
}) {
  const isToday = day === today;
  const label = `${longDay.format(dateForKey(day))}${isToday ? ', today' : ''}, ${count} ${count === 1 ? 'event' : 'events'}`;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected }}
    onPress={onPress} style={({ pressed }) => [
      styles.day, preview && styles.previewDay,
      { borderColor: isToday ? colors.accent : 'transparent' },
      selected && { backgroundColor: colors.accentSoft, borderColor: colors.accent },
      pressed && styles.faded,
    ]}>
    <Text maxFontSizeMultiplier={1.5} style={[styles.dayNumber, { color: selected || isToday ? colors.accent : colors.text }]}>
      {Number(day.slice(8))}
    </Text>
    <View style={[styles.dot, count > 0 && { backgroundColor: colors.accent }]} />
    {preview?.slice(0, 2).map(event =>
      <Text key={event.id} numberOfLines={2} style={[styles.previewTitle, { color: colors.text }]}>{event.title}</Text>,
    )}
    {preview && count > 2 ? <Text style={[styles.previewTitle, { color: colors.secondary }]}>+{count - 2} more</Text> : null}
  </Pressable>;
}

function YearOverview({ year, today, counts, colors, columns, onMonth }: {
  year: string;
  today: string;
  counts: Record<string, number>;
  colors: CalendarColors;
  columns: number;
  onMonth: (month: string) => void;
}) {
  const first = year + '-01-01';
  return <View style={styles.yearGrid}>
    {Array.from({ length: 12 }, (_, index) => {
      const month = shiftCalendarMonth(first, index);
      const cells = monthCells(month, true);
      const eventDays = cells.filter(day => day && counts[day]).length;
      const title = monthName.format(dateForKey(month));
      return <View key={month} style={{ width: columns === 3 ? '33.333333%' : '50%', padding: 4 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${title} ${year}, ${eventDays} ${eventDays === 1 ? 'day' : 'days'} with events`}
          onPress={() => onMonth(month)} style={({ pressed }) => [
            styles.yearMonth, { borderColor: colors.line, backgroundColor: colors.surface }, pressed && styles.faded,
          ]}>
          <Text style={[styles.miniHeading, { color: colors.text }]}>{title}</Text>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {calendarRows(cells, weekdays.length).map((week, index) => <View key={index} style={styles.calendarRow}>
              {week.map((day, slot) => <View key={day ?? slot}
                style={[styles.miniDay, day === today && { backgroundColor: colors.accentSoft }]}>
                {day ? <>
                  <Text allowFontScaling={false} style={[styles.miniNumber, { color: counts[day] ? colors.accent : colors.secondary },
                    Boolean(counts[day]) && styles.bold]}>{Number(day.slice(8))}</Text>
                  <View style={[styles.miniDot, Boolean(counts[day]) && { backgroundColor: colors.accent }]} />
                </> : null}
              </View>)}
            </View>)}
          </View>
        </Pressable>
      </View>;
    })}
  </View>;
}

function eventTimeText(event: CalendarOccurrence, day: string) {
  if (event.allDay) return 'All day';
  const startDay = churchDateKey(event.startDate);
  const endDay = event.endDate === undefined ? startDay : churchDateKey(event.endDate);
  if (day === startDay) {
    return event.endDate && event.endDate > event.startDate && endDay === day
      ? eventTime.format(event.startDate) + '–' + eventTime.format(event.endDate)
      : eventTime.format(event.startDate);
  }
  return event.endDate && day === endDay ? 'Until ' + eventTime.format(event.endDate) : 'Continues';
}

function DailyEvents({ day, events, colors, showEmpty }: {
  day: string; events: CalendarOccurrence[]; colors: CalendarColors; showEmpty?: boolean;
}) {
  const [expanded, setExpanded] = useState<string>();
  return <View style={styles.daily}>
    <Text accessibilityRole="header" style={[styles.dailyHeading, { color: colors.text }]}>{longDay.format(dateForKey(day))}</Text>
    {events.length === 0 && showEmpty ? <Text style={[styles.message, { color: colors.secondary }]}>No events scheduled.</Text> : null}
    {events.map(event => {
      const isOpen = event.id === expanded;
      const metadata = [eventTimeText(event, day), event.detail].filter(Boolean).join(' · ');
      const content = <View style={styles.eventBody}>
        <Text style={[styles.eventTitle, { color: colors.text }]}>{event.title}</Text>
        <Text style={[styles.eventTime, { color: colors.secondary }]}>{metadata}</Text>
      </View>;
      const outline = [styles.event, { borderColor: colors.line }];
      return <View key={event.id}>
        {event.body ? <Pressable accessibilityRole="button" accessibilityState={{ expanded: isOpen }}
          onPress={() => setExpanded(isOpen ? undefined : event.id)}
          style={({ pressed }) => [...outline, pressed && styles.faded]}>
          {content}
          <MaterialCommunityIcons name={isOpen ? 'chevron-up' : 'chevron-down'} color={colors.accent} size={21} accessible={false} />
        </Pressable> : <View style={outline}>{content}</View>}
        {isOpen && event.body ? <Text style={[styles.description, { color: colors.text }]}>{event.body}</Text> : null}
      </View>;
    })}
  </View>;
}

export function MemberCalendar({ user, colors, selection, onChange }: {
  user: User; colors: CalendarColors; selection: Selection; onChange: (selection: Selection) => void;
}) {
  const { view, anchor, day } = selection;
  const { width, fontScale } = useWindowDimensions();
  const today = churchDateKey(Date.now());
  const range = calendarRange(view, anchor);
  const { from, to } = range;
  const path = '/api/member/mobile/calendar?from=' + from + '&to=' + to + (view === 'year' ? '&summary=1' : '');
  const result = useHubData<CalendarResponse>(user, path);
  const data = result.data?.range?.from === from && result.data.range.to === to ? result.data : undefined;
  const items = data?.items ?? emptyEvents;
  const byDay = useMemo(() => {
    const groups = new Map<string, CalendarOccurrence[]>();
    for (const item of items) {
      const days = occurrenceDays(item, { from, to });
      for (const date of view === 'upcoming' ? days.slice(0, 1) : days) {
        const events = groups.get(date) ?? [];
        events.push(item);
        groups.set(date, events);
      }
    }
    return groups;
  }, [items, from, to, view]);

  function openPeriod(nextView: CalendarView, date: string) {
    onChange({ view: nextView, anchor: date, day: date });
  }

  const previous = adjacentAnchor(view, range, -1);
  const next = adjacentAnchor(view, range, 1);
  const previousRange = calendarRange(view, previous);
  const nextRange = calendarRange(view, next);
  const hasDetails = Boolean(data);
  const wait = !data && !result.error && (result.loading || !result.data);
  const error = !data && !wait;
  const dates = view === 'month' ? monthCells(from) : view === 'week' || view === 'threeDays' ? datesInRange(range) : [];
  const columns = view === 'threeDays' ? 3 : weekdays.length;
  const gridWidth = columns * (Platform.OS === 'ios' ? 44 : 48);
  const periodLabel = view === 'threeDays' ? '3 days' : view;
  const controlWidth = fontScale > 1.4 ? '50%' : '25%';
  const dayCells = view === 'week' || view === 'month' || view === 'threeDays';
  const grid = dayCells ? <View style={{ minWidth: gridWidth }}>
    <View style={styles.calendarRow}>
      {(view === 'threeDays' ? dates.map(date => weekdays[weekdayForKey(date!)]) : weekdays).map(label =>
        <View key={label} style={styles.dayCell}>
          <Text accessible={false} maxFontSizeMultiplier={1.35} style={[styles.weekday, { color: colors.secondary }]}>{label}</Text>
        </View>,
      )}
    </View>
    {calendarRows(dates, columns).map((week, index) => <View key={index} style={styles.calendarRow}>
      {week.map((date, slot) => <View key={date ?? slot} style={styles.dayCell}>
        {date ? <CalendarDay day={date} today={today} selected={date === day}
          count={byDay.get(date)?.length ?? 0} preview={view === 'threeDays' ? byDay.get(date) ?? emptyEvents : undefined}
          colors={colors} onPress={() => onChange({ ...selection, day: date })} /> : null}
      </View>)}
    </View>)}
  </View> : null;

  return <View style={styles.calendar}>
    <View style={[styles.controls, { backgroundColor: colors.surface, borderColor: colors.line }]} accessibilityLabel="Calendar view">
      {views.map(({ id, label }) => <View key={id} style={{ width: controlWidth }}>
        <CalendarButton label={label} selected={id === view} colors={colors}
          onPress={() => openPeriod(id, view === 'upcoming' ? today : day)} />
      </View>)}
    </View>
    <View style={styles.period}>
      <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[styles.periodTitle, { color: colors.text }]}>
        {periodTitle(view, range)}
      </Text>
      {view !== 'upcoming' ? <View style={styles.periodNavigation}>
        <CalendarButton label={`Previous ${periodLabel}`} icon="chevron-left" colors={colors}
          disabled={!isCalendarRange(previousRange.from, previousRange.to)}
          onPress={() => openPeriod(view, previous)} />
        <CalendarButton label={`Next ${periodLabel}`} icon="chevron-right" colors={colors}
          disabled={!isCalendarRange(nextRange.from, nextRange.to)}
          onPress={() => openPeriod(view, next)} />
      </View> : null}
    </View>
    {view !== 'upcoming' ? <CalendarButton label="Today" colors={colors} onPress={() => openPeriod(view, today)} /> : null}
    {grid ? (width - 40 < gridWidth
      ? <ScrollView horizontal showsHorizontalScrollIndicator>{grid}</ScrollView>
      : grid) : null}
    {wait ? <View style={styles.loading}>
      <ActivityIndicator color={colors.accent} />
      <Text accessibilityLiveRegion="polite" style={[styles.message, { color: colors.secondary }]}>Loading events…</Text>
    </View> : null}
    {error ? <View style={styles.status}>
      <Text accessibilityLiveRegion="polite" style={[styles.message, { color: colors.secondary }]}>Couldn’t load calendar events.</Text>
      <CalendarButton label="Try again" colors={colors} onPress={() => void result.reload()} />
    </View> : null}
    {view === 'year' && hasDetails ? (
      <YearOverview year={from.slice(0, 4)} today={today} counts={data?.days ?? {}} colors={colors}
        columns={width >= 600 ? 3 : 2} onMonth={month => openPeriod('month', today.startsWith(month.slice(0, 7)) ? today : month)} />
    ) : null}
    {dayCells && hasDetails ? <DailyEvents key={day} day={day} events={byDay.get(day) ?? emptyEvents} colors={colors} showEmpty /> : null}
    {view === 'upcoming' && hasDetails ? <>
      {byDay.size === 0 ? <Text style={[styles.message, { color: colors.secondary }]}>No upcoming events.</Text> : null}
      {Array.from(byDay.entries()).sort(([first], [second]) => first.localeCompare(second)).map(([date, events]) =>
        <DailyEvents key={date} day={date} events={events} colors={colors} />,
      )}
    </> : null}
    <View style={[styles.calendarActions, { borderColor: colors.line }]}>
      {view !== 'upcoming' ? <CalendarButton label="View upcoming events" colors={colors} onPress={() => openPeriod('upcoming', today)} /> : null}
      <CalendarButton label="Share calendar subscription link" colors={colors} onPress={() => {
        if (origin) void Share.share({ message: origin + '/api/calendar/feed' }).catch(
          () => Alert.alert('Couldn’t share the calendar link', 'Please try again.'),
        );
      }} />
    </View>
  </View>;
}

const styles = StyleSheet.create({
  calendar: { gap: 10 },
  controls: { flexDirection: 'row', flexWrap: 'wrap', padding: 3, borderWidth: StyleSheet.hairlineWidth, borderRadius: 13 },
  control: { minWidth: 48, minHeight: 48, maxWidth: '100%', justifyContent: 'center', borderRadius: 10, paddingVertical: 6 },
  centeredControl: { alignItems: 'center', paddingHorizontal: 6 },
  textControl: { alignItems: 'flex-start' },
  controlText: { fontSize: 14, fontWeight: '700', textAlign: 'left' },
  centeredText: { textAlign: 'center' },
  faded: { opacity: 0.55 },
  period: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 8 },
  periodTitle: { flexGrow: 1, flexShrink: 1, flexBasis: 150, fontSize: 22, fontWeight: '700', textAlign: 'left' },
  periodNavigation: { flexDirection: 'row', marginLeft: 'auto' },
  calendarRow: { flexDirection: 'row' },
  dayCell: { flex: 1, minWidth: 0, minHeight: 24 },
  weekday: { textAlign: 'center', fontSize: 12, fontWeight: '600', paddingVertical: 4 },
  day: { minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: 10, borderWidth: 1, paddingVertical: 3 },
  previewDay: { flex: 1, minHeight: 99, justifyContent: 'flex-start', paddingHorizontal: 5, paddingTop: 6 },
  dayNumber: { fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'] },
  dot: { width: 5, height: 5, borderRadius: 3 },
  previewTitle: { alignSelf: 'stretch', fontSize: 12, lineHeight: 16, textAlign: 'left' },
  yearGrid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 },
  yearMonth: { flex: 1, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 9, gap: 6 },
  miniHeading: { textAlign: 'left', fontSize: 16, fontWeight: '700' },
  miniDay: { flex: 1, minWidth: 0, height: 20, alignItems: 'center', justifyContent: 'center', borderRadius: 5 },
  miniNumber: { fontSize: 10, fontVariant: ['tabular-nums'] },
  miniDot: { width: 3, height: 3, borderRadius: 2 },
  bold: { fontWeight: '800' },
  daily: { gap: 3, marginTop: 8 },
  dailyHeading: { textAlign: 'left', fontSize: 19, fontWeight: '700', marginBottom: 4 },
  message: { textAlign: 'left', fontSize: 15, lineHeight: 21 },
  status: { alignItems: 'flex-start', gap: 6, paddingVertical: 12 },
  loading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingVertical: 12 },
  event: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 8 },
  eventBody: { flex: 1, minWidth: 0, gap: 3 },
  eventTitle: { textAlign: 'left', fontSize: 17, fontWeight: '600' },
  eventTime: { textAlign: 'left', fontSize: 14 },
  description: { textAlign: 'left', fontSize: 16, lineHeight: 23, paddingBottom: 12 },
  calendarActions: { marginTop: 6, borderTopWidth: StyleSheet.hairlineWidth, alignItems: 'flex-start' },
});
