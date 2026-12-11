import { useRef, useState } from 'react';
import DateTimePicker from '@react-native-community/datetimepicker';
import { ActivityIndicator, Alert, Platform, StyleSheet, View } from 'react-native';
import { churchDateKey, dateForKey, shiftCalendarDay } from '../src/lib/calendar/mobileCalendar';
import { recurrenceTypes, type CalendarEditScope, type StaffEvent, type StaffEventFields } from '../src/lib/staff/contracts';
import { HubRequestError, hubRequest } from './hub';
import { useHubData } from './useHubData';
import { staffMessage, staffOperationId, staffPath, useStaffBack, type StaffPalette, type StaffProps } from './staffUI';

const dayLabel = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const scopes: { id: CalendarEditScope; label: string }[] = [
  { id: 'event', label: 'This event' },
  { id: 'future', label: 'This and future events' },
  { id: 'series', label: 'Entire series' },
];

function newEvent(day: string): StaffEventFields {
  return {
    title: '', description: '', location: '', categoryId: '',
    startDay: day, endDay: day, startTime: '09:00', endTime: '10:00', allDay: false,
    repeat: 'none', interval: 1, weekdays: [], until: '', monthlyMode: 'sameDay', nth: 1, weekday: 0,
  };
}

type CalendarData = { items: StaffEvent[]; categories: { id: string; name: string }[] };

export function StaffCalendar<P extends StaffPalette>(props: StaffProps<P> & { onBack: () => void; createOnOpen?: boolean; onContentChanged?: () => void }) {
  const { user, colors, ui } = props;
  const { Back, Button, Message, Row } = ui;
  const [start, setStart] = useState(() => churchDateKey(Date.now()));
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState<StaffEvent | 'new' | undefined>(props.createOnOpen ? 'new' : undefined);
  const result = useHubData<CalendarData>(user, staffPath + 'calendar?from=' + start);
  const from = dateForKey(start);
  useStaffBack(Boolean(editing), () => setEditing(undefined));

  if (editing) return <EventEditor {...props} start={start} event={editing === 'new' ? undefined : editing}
    categories={result.data?.categories ?? []} onBack={() => setEditing(undefined)}
    onSaved={message => { setNotice(message); setEditing(undefined); void result.reload(); props.onContentChanged?.(); }} />;

  return <>
    <Back label="Back to staff tools" colors={colors} onPress={props.onBack} />
    {notice && <Message colors={colors}>{notice}</Message>}
    <Button label="Add calendar event" colors={colors} primary onPress={() => setEditing('new')} />
    <View style={styles.actions}>
      <CalendarPicker {...props} label="Find events from" value={start} onChange={setStart} />
      <Button label="Next two months" colors={colors} disabled={start > '2199-07-31'}
        onPress={() => setStart(shiftCalendarDay(start, 62))} />
    </View>
    <Message colors={colors}>Events from {dayLabel.format(from)} · Sioux Falls time</Message>
    {result.loading && !result.data && <ActivityIndicator color={colors.accent} accessibilityLabel="Loading calendar events" />}
    {result.error && <Button label="Reload events" colors={colors} onPress={() => void result.reload()} />}
    {result.data?.items.length === 0 && <Message colors={colors}>No events in this date range.</Message>}
    {result.data?.items.map(item => <Row key={item.id + ':' + item.day} title={item.fields.title} colors={colors}
      detail={[dayLabel.format(dateForKey(item.day)), item.fields.allDay ? 'All day' : item.fields.startTime,
        item.series ? 'Repeating event' : ''].filter(Boolean).join(' · ')}
      action={() => setEditing(item)} />)}
  </>;
}

function EventEditor<P extends StaffPalette>({ user, colors, ui, start, event, categories, onBack, onSaved }: StaffProps<P> & {
  start: string; event?: StaffEvent; categories: CalendarData['categories']; onBack: () => void; onSaved: (message: string) => void;
}) {
  const { Back, Button, Field, Message, Section, Toggle } = ui;
  const [scope, setScope] = useState<CalendarEditScope>('event');
  const occurrence = () => event
    ? { ...event.fields, ...(event.series && { repeat: 'none' as const, until: '' }) }
    : newEvent(start);
  const [fields, setFields] = useState<StaffEventFields>(occurrence);
  const [interval, setInterval] = useState(String(fields.interval));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [showRepeats, setShowRepeats] = useState(fields.repeat !== 'none');
  const operation = useRef<{ id: string; contents: string }>(undefined);

  function selectScope(next: CalendarEditScope) {
    if (!event?.series || next === scope) return;
    const reset = () => {
      const nextFields = next === 'series' ? event.series! : next === 'future' ? event.fields : occurrence();
      setFields(nextFields);
      setInterval(String(nextFields.interval));
      setShowRepeats(nextFields.repeat !== 'none');
      setScope(next);
      setNotice('');
    };
    if (JSON.stringify(fields) !== JSON.stringify(scope === 'series' ? event.series : scope === 'future' ? event.fields : occurrence())) {
      Alert.alert('Change which events you’re editing?', 'This will discard your unsaved changes to this event.', [
        { text: 'Keep editing', style: 'cancel' }, { text: 'Change scope', onPress: reset },
      ]);
    } else reset();
  }

  const patch = (value: Partial<StaffEventFields>) => setFields(current => ({ ...current, ...value }));
  const seriesRange = event?.series ? [
    dayLabel.format(dateForKey(scope === 'future' ? event.day : event.series.startDay)),
    event.series.until ? dayLabel.format(dateForKey(event.series.until)) : 'no scheduled end date',
  ].join(' through ') : '';
  const mayRepeat = !event?.series || scope !== 'event';

  async function save(cancelEvent = false) {
    setBusy(true);
    setNotice('');
    try {
      const body = {
        ...(event && { id: event.id, version: event.version, ...(event.series && { date: event.day }) }),
        scope, cancel: cancelEvent, fields: { ...fields, interval: Number(interval) },
      };
      const contents = JSON.stringify(body);
      if (operation.current?.contents !== contents) operation.current = { id: staffOperationId(), contents };
      await hubRequest(user, staffPath + 'calendar', {
        method: 'POST', body: JSON.stringify({ ...body, operation: operation.current.id }),
      });
      onSaved(cancelEvent ? 'Event canceled.' : 'Calendar saved.');
    } catch (error) {
      setNotice(staffMessage(error, 'Couldn’t confirm the calendar change. Retry the same change or reload the calendar.'));
      if (error instanceof HubRequestError && error.status === 409) operation.current = undefined;
    } finally {
      setBusy(false);
    }
  }

  function confirm(cancelEvent = false) {
    if (!event?.series && !cancelEvent) { void save(); return; }
    const selection = scopes.find(option => option.id === scope)?.label ?? 'This event';
    const description = event?.series && scope !== 'event'
      ? selection + ' affects ' + seriesRange + (scope === 'series' ? ', including any past dates.' : '.') : fields.title;
    Alert.alert(cancelEvent ? 'Cancel calendar event?' : 'Save calendar changes?', description, [
      { text: 'Keep editing', style: 'cancel' },
      { text: cancelEvent ? 'Cancel event' : 'Save changes', style: cancelEvent ? 'destructive' : 'default', onPress: () => void save(cancelEvent) },
    ]);
  }

  return <>
    <Back label="Back to calendar events" colors={colors} disabled={busy} onPress={onBack} />
    {event?.series && <Section title="Which events?" colors={colors}>
      {scopes.map(option => <Button key={option.id} label={option.label} colors={colors} selected={scope === option.id}
        disabled={busy} onPress={() => selectScope(option.id)} />)}
      {scope !== 'event' && <Message colors={colors}>{seriesRange}{scope === 'series' ? ' · Includes past dates' : ''}</Message>}
    </Section>}
    <Field label="Event title" value={fields.title} onChange={title => patch({ title })} colors={colors} disabled={busy} />
    <CalendarPicker user={user} colors={colors} ui={ui} label="Start date" value={fields.startDay}
      onChange={startDay => patch({ startDay, ...(fields.endDay < startDay || fields.endDay === fields.startDay ? { endDay: startDay } : {}) })}
      disabled={busy} />
    <CalendarPicker user={user} colors={colors} ui={ui} label="End date" value={fields.endDay}
      onChange={endDay => patch({ endDay })} disabled={busy} minimumDate={fields.startDay} />
    <Toggle label="All day" colors={colors} value={fields.allDay} disabled={busy} onChange={allDay => patch({ allDay })} />
    {!fields.allDay && <>
      <Message colors={colors}>Sioux Falls time</Message>
      <CalendarPicker user={user} colors={colors} ui={ui} mode="time" label="Start time" value={fields.startTime}
        onChange={startTime => patch({ startTime })} disabled={busy} />
      <CalendarPicker user={user} colors={colors} ui={ui} mode="time" label="End time" value={fields.endTime}
        onChange={endTime => patch({ endTime })} disabled={busy} />
    </>}
    <Field label="Location" value={fields.location} onChange={location => patch({ location })} colors={colors} disabled={busy} />
    <Field label="Description" value={fields.description} onChange={description => patch({ description })} colors={colors} disabled={busy} multiline />
    {categories.length > 0 && <Section title="Category" colors={colors}>
      {[{ id: '', name: 'No category' }, ...categories].map(option => <Button key={option.id} label={option.name} colors={colors}
        disabled={busy} selected={fields.categoryId === option.id} onPress={() => patch({ categoryId: option.id })} />)}
    </Section>}
    {mayRepeat && <>
      <Button label={showRepeats ? 'Hide repeat options' : 'Repeats'} colors={colors} onPress={() => setShowRepeats(!showRepeats)} />
      {showRepeats && <Section title="Repeat schedule" colors={colors}>
        {recurrenceTypes.map(value => <Button key={value}
          label={value === 'none' ? 'Does not repeat' : value[0].toUpperCase() + value.slice(1)}
          colors={colors} disabled={busy} selected={fields.repeat === value} onPress={() => patch({ repeat: value })} />)}
        {fields.repeat !== 'none' && <>
          <Field label="Repeat interval" value={interval} onChange={setInterval} colors={colors} disabled={busy} keyboardType="number-pad" />
          <CalendarPicker user={user} colors={colors} ui={ui} label="Repeat until" value={fields.until}
            onChange={until => patch({ until })} disabled={busy} minimumDate={fields.startDay} />
          {fields.until && <Button label="Clear repeat end date" colors={colors} disabled={busy} onPress={() => patch({ until: '' })} />}
        </>}
        {fields.repeat === 'weekly' && <Section title="Repeat on" colors={colors}>
          <Message colors={colors}>Leave all days clear to repeat on the start day.</Message>
          {weekdays.map((label, day) => <Toggle key={label} label={label} colors={colors} disabled={busy}
            value={fields.weekdays.includes(day)}
            onChange={value => patch({ weekdays: value ? [...fields.weekdays, day] : fields.weekdays.filter(current => current !== day) })} />)}
        </Section>}
        {fields.repeat === 'monthly' && <>
          <Toggle label="Repeat on a specific weekday" colors={colors} disabled={busy} value={fields.monthlyMode === 'nthWeekday'}
            onChange={value => patch({ monthlyMode: value ? 'nthWeekday' : 'sameDay' })} />
          {fields.monthlyMode === 'nthWeekday' && <>
            <View style={styles.actions}>{[1, 2, 3, 4, 5, -1].map((nth, index) => <Button key={nth}
              label={['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Last'][index]} colors={colors} selected={fields.nth === nth}
              disabled={busy} onPress={() => patch({ nth })} />)}</View>
            {weekdays.map((label, weekday) => <Button key={label} label={label} colors={colors} selected={fields.weekday === weekday}
              disabled={busy} onPress={() => patch({ weekday })} />)}
          </>}
        </>}
      </Section>}
    </>}
    {notice && <Message colors={colors}>{notice}</Message>}
    <Button label={busy ? 'Saving…' : 'Save calendar event'} colors={colors} primary disabled={busy || !fields.title.trim()} onPress={() => confirm()} />
    {event && <Button label="Cancel event" colors={colors} disabled={busy} onPress={() => confirm(true)} />}
  </>;
}

const timeLabel = new Intl.DateTimeFormat('en-US', { timeStyle: 'short', timeZone: 'UTC' });

function CalendarPicker<P extends StaffPalette>({ colors, ui, label, value, onChange, disabled, minimumDate, mode = 'date' }:
  StaffProps<P> & { label: string; value: string; onChange: (value: string) => void; disabled?: boolean;
    minimumDate?: string; mode?: 'date' | 'time' }) {
  const { Button } = ui;
  const [open, setOpen] = useState(false);
  const input = mode === 'date' ? dateForKey(value || minimumDate || churchDateKey(Date.now()))
    : new Date('2000-01-01T' + (value || '09:00') + ':00Z');
  const display = value ? (mode === 'date' ? dayLabel : timeLabel).format(input) : 'No end date';
  return <>
    <Button label={label + ': ' + display} colors={colors} disabled={disabled} onPress={() => setOpen(current => !current)} />
    {open && !disabled && <View>
      <DateTimePicker
        value={input} mode={mode} timeZoneName="UTC" display={Platform.OS === 'ios' ? 'spinner' : 'default'}
        minimumDate={minimumDate ? dateForKey(minimumDate) : undefined}
        onValueChange={(_, date) => {
          if (Platform.OS !== 'ios') setOpen(false);
          onChange(date.toISOString().slice(mode === 'date' ? 0 : 11, mode === 'date' ? 10 : 16));
        }}
        onDismiss={() => setOpen(false)}
      />
      {Platform.OS === 'ios' && <Button label="Done" colors={colors} onPress={() => {
        if (!value) onChange(input.toISOString().slice(0, 10));
        setOpen(false);
      }} />}
    </View>}
  </>;
}

const styles = StyleSheet.create({ actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 } });
