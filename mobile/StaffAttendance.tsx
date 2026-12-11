import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { churchDateKey, dateForKey, shiftCalendarDay, weekdayForKey } from '../src/lib/calendar/mobileCalendar';
import type { AttendanceChange, AttendanceDay, AttendanceEntry } from '../src/lib/staff/contracts';
import { hubRequest } from './hub';
import { useHubData } from './useHubData';
import { staffMessage, staffPath, type StaffPalette, type StaffProps } from './staffUI';

type Draft = Record<string, AttendanceChange>;
type Conflict = { id: string; entry: AttendanceEntry | null };

const dayLabel = new Intl.DateTimeFormat('en-US', { dateStyle: 'full', timeZone: 'UTC' });
const countLabel = (entry: AttendanceEntry) => entry.count === null ? 'Unmarked' : String(entry.count);

export function StaffAttendance<P extends StaffPalette>(props: StaffProps<P>) {
  const today = churchDateKey(Date.now());
  const [day, setDay] = useState(() => shiftCalendarDay(today, -weekdayForKey(today)));
  const { Button, Message } = props.ui;
  return <>
    <Message colors={props.colors}>{dayLabel.format(dateForKey(day))}</Message>
    <View style={styles.actions}>
      <Button label="Previous Sunday" colors={props.colors} onPress={() => setDay(shiftCalendarDay(day, -7))} />
      <Button label="Next Sunday" colors={props.colors} onPress={() => setDay(shiftCalendarDay(day, 7))} />
    </View>
    <AttendanceForDay key={day} {...props} day={day} />
  </>;
}

function AttendanceForDay<P extends StaffPalette>({ user, colors, ui, day }: StaffProps<P> & { day: string }) {
  const { Button, Field, Message, Row, Toggle } = ui;
  const key = 'church-commons.attendance.' + user.uid + '.' + day;
  const result = useHubData<AttendanceDay & { noService: boolean }>(user, staffPath + 'attendance?day=' + day);
  const [draft, setDraft] = useState<Draft>({});
  const [ready, setReady] = useState(false);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(40);
  const [expanded, setExpanded] = useState('');
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [notice, setNotice] = useState('');
  const [storageWarning, setStorageWarning] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(key).then(value => {
      if (active && value) setDraft(JSON.parse(value) as Draft);
    }).catch(() => { if (active) setStorageWarning(true); }).finally(() => {
      if (active) setReady(true);
    });
    return () => { active = false; };
  }, [key]);

  useEffect(() => {
    if (!ready) return;
    const save = Object.keys(draft).length ? AsyncStorage.setItem(key, JSON.stringify(draft)) : AsyncStorage.removeItem(key);
    void save.catch(() => setStorageWarning(true));
  }, [draft, key, ready]);

  const pending = Object.values(draft);

  function change(id: string, original: AttendanceEntry, patch: Partial<AttendanceEntry>) {
    setDraft(current => ({
      ...current, [id]: { id, before: current[id]?.before ?? original, after: { ...(current[id]?.after ?? original), ...patch } },
    }));
    setNotice('');
  }

  function resolve(conflict: Conflict, useMine: boolean) {
    setDraft(current => {
      const next = { ...current };
      if (useMine && conflict.entry && next[conflict.id]) {
        next[conflict.id] = { ...next[conflict.id], before: conflict.entry };
      } else {
        delete next[conflict.id];
      }
      return next;
    });
    setConflicts(current => current.filter(item => item.id !== conflict.id));
    if (!useMine) void result.reload();
  }

  async function save() {
    setBusy(true);
    setNotice('');
    try {
      const reply = await hubRequest<{ conflicts: Conflict[] }>(user, staffPath + 'attendance', {
        method: 'POST', body: JSON.stringify({ day, changes: pending }),
      });
      if (reply.conflicts.length) {
        setConflicts(reply.conflicts);
        setNotice('Someone changed some of these entries. Review them before saving.');
      } else {
        await result.reload();
        setDraft({});
        setNotice('Attendance saved.');
      }
    } catch (error) {
      setNotice(staffMessage(error, 'Couldn’t connect. Your attendance is pending on this phone.'));
    } finally {
      setBusy(false);
    }
  }

  if (!ready || (result.loading && !result.data)) return <ActivityIndicator color={colors.accent} accessibilityLabel="Loading attendance" />;
  const houses = result.data?.households ?? [];
  const normalized = query.trim().toLowerCase();
  const visible = houses.filter(row => [row.name, ...row.members].join(' ').toLowerCase().includes(normalized));

  return <>
    {storageWarning && <Message colors={colors}>This phone couldn’t confirm that it saved the local draft.</Message>}
    {result.error && <>
      <Message colors={colors}>Couldn’t load the latest attendance from the Hub.</Message>
      <Button label="Reconnect" colors={colors} onPress={() => void result.reload()} />
    </>}
    {notice ? <Message colors={colors}>{notice}</Message> : null}
    {pending.length ? <Message colors={colors}>{pending.length} household {pending.length === 1 ? 'entry' : 'entries'} pending</Message> : null}
    {result.data?.noService && <Message colors={colors}>This Sunday is marked as no service.</Message>}
    {conflicts.map(conflict => {
      const row = houses.find(item => item.id === conflict.id);
      const draftEntry = draft[conflict.id]?.after;
      return <View key={conflict.id} style={[styles.row, { borderColor: colors.line }]}>
        <Row title={row?.name ?? 'Household no longer on the roster'} colors={colors} />
        {conflict.entry && draftEntry && <>
          <Message colors={colors}>Saved on the Hub: {countLabel(conflict.entry)}. Your draft: {countLabel(draftEntry)}.</Message>
          <Message colors={colors}>{[
            conflict.entry.exemption !== draftEntry.exemption && 'exemption',
            conflict.entry.notes !== draftEntry.notes && 'visitor notes',
            (conflict.entry.wantedMoreInformation !== draftEntry.wantedMoreInformation
              || conflict.entry.hasBeenContacted !== draftEntry.hasBeenContacted
              || conflict.entry.contactedBy !== draftEntry.contactedBy) && 'visitor follow-up',
          ].filter(Boolean).length ? 'Other household details differ. Review the entry before deciding which version to keep.' : 'The attendance count differs.'}</Message>
          <Button label="Keep my entry" colors={colors} onPress={() => resolve(conflict, true)} />
        </>}
        <Button label="Use the Hub entry" colors={colors} onPress={() => resolve(conflict, false)} />
      </View>;
    })}
    <Button label={busy ? 'Saving attendance…' : 'Save attendance'} primary colors={colors}
      disabled={busy || !pending.length || conflicts.length > 0 || result.data?.noService === true} onPress={() => void save()} />
    {result.data && !result.data.noService && <>
      <Field label="Find a household or member" colors={colors} value={query} onChange={value => { setQuery(value); setLimit(40); }} disabled={busy} />
      {visible.length === 0 && <Message colors={colors}>No households found.</Message>}
      {visible.slice(0, limit).map(row => {
        const value = draft[row.id]?.after ?? row.entry;
        const update = (patch: Partial<AttendanceEntry>) => change(row.id, row.entry, patch);
        return <View key={row.id} style={[styles.row, { borderColor: colors.line }]}>
          <Row title={row.name} colors={colors} detail={row.visitor ? 'Visitor household' : undefined}
            action={() => setExpanded(current => current === row.id ? '' : row.id)} />
          <View style={styles.actions}>
            <Button label="−1" accessibilityLabel={'Subtract one from ' + row.name} colors={colors} disabled={busy || value.count === null || value.count === 0}
              onPress={() => update({ count: (value.count ?? 1) - 1 })} />
            <Text style={{ minWidth: 76, textAlign: 'center', color: colors.text }}>{countLabel(value)}</Text>
            <Button label="+1" accessibilityLabel={'Add one to ' + row.name} colors={colors} disabled={busy || value.count === 1000}
              onPress={() => update({ count: (value.count ?? 0) + 1 })} />
            <Button label={value.count === null ? 'Mark zero' : 'Clear count'} colors={colors} disabled={busy}
              onPress={() => update({ count: value.count === null ? 0 : null })} />
          </View>
          {expanded === row.id && <>
            <Field label="Exemption note" colors={colors} value={value.exemption} onChange={exemption => update({ exemption })}
              disabled={busy || row.longTermExempt} />
            {row.visitor && <>
              <Field label="Visitor notes" multiline colors={colors} value={value.notes} onChange={notes => update({ notes })} disabled={busy} />
              <Toggle label="Wants more information" colors={colors} value={value.wantedMoreInformation} disabled={busy}
                onChange={wantedMoreInformation => update({ wantedMoreInformation })} />
              <Toggle label="Has been contacted" colors={colors} value={value.hasBeenContacted} disabled={busy}
                onChange={hasBeenContacted => update({ hasBeenContacted })} />
              {value.hasBeenContacted && <Field label="Contacted by" colors={colors} value={value.contactedBy}
                onChange={contactedBy => update({ contactedBy })} disabled={busy} />}
            </>}
          </>}
        </View>;
      })}
      {visible.length > limit && <Button label="Show more households" colors={colors} onPress={() => setLimit(limit + 40)} />}
      {pending.length > 0 && visible.length > 8 && <Button label={busy ? 'Saving attendance…' : 'Save attendance'}
        primary colors={colors} disabled={busy || conflicts.length > 0} onPress={() => void save()} />}
    </>}
  </>;
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  row: { borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: 8 },
});
