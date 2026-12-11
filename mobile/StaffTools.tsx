import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { File } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import { announcementTypes, emailAudiences, type EmailDelivery, type StaffLifeGroup } from '../src/lib/staff/contracts';
import { HubRequestError, hubRequest } from './hub';
import { useHubData } from './useHubData';
import { staffMessage, staffOperationId, staffPath, useStaffBack, type StaffPalette, type StaffProps } from './staffUI';

export function StaffAnnouncement<P extends StaffPalette>({ user, colors, ui, onContentChanged }:
  StaffProps<P> & { onContentChanged?: () => void }) {
  const { Button, Field, Message, Section } = ui;
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [type, setType] = useState<typeof announcementTypes[number]>('General');
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const operation = useRef<string>(undefined);
  const sending = useRef(false);

  async function publish() {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setNotice('');
    try {
      operation.current ??= staffOperationId();
      await hubRequest(user, staffPath + 'announcements', {
        method: 'POST', body: JSON.stringify({ id: operation.current, title, type, content }),
      });
      setPreview(false);
      setTitle('');
      setContent('');
      setNotice('Announcement published.');
      onContentChanged?.();
      operation.current = undefined;
    } catch (error) {
      setNotice(staffMessage(error, 'Couldn’t confirm publication. Retry the same announcement to check.'));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return <>
    {notice ? <Message colors={colors}>{notice}</Message> : null}
    {preview ? <>
      <Section title={title.trim()} colors={colors}>
        <Message colors={colors}>{type}</Message>
        <Message colors={colors}>{content.trim()}</Message>
      </Section>
      <Message colors={colors}>Publishing adds this to the Hub and sends subscriber emails and opted-in alerts.</Message>
      <Button label={busy ? 'Publishing…' : 'Publish announcement'} colors={colors} primary disabled={busy} onPress={() => void publish()} />
      <Button label="Edit announcement" colors={colors} disabled={busy || Boolean(operation.current)} onPress={() => setPreview(false)} />
    </> : <>
      <Field label="Title" colors={colors} value={title} onChange={setTitle} disabled={busy} />
      <Section title="Announcement category" colors={colors}>
        {announcementTypes.map(item => <Button key={item} label={item} colors={colors} selected={type === item} onPress={() => setType(item)} />)}
      </Section>
      <Field label="Announcement" colors={colors} value={content} onChange={setContent} multiline disabled={busy} />
      <Button label="Preview announcement" colors={colors} primary disabled={!title.trim() || !content.trim()}
        onPress={() => { setPreview(true); setNotice(''); }} />
    </>}
  </>;
}

type Choice = { id: string; label: string; listId?: string };
type EmailPreview = { count: number; revision: string; suppressedCount: number };

export function StaffEmail<P extends StaffPalette>({ user, colors, ui }: StaffProps<P>) {
  const { Button, Field, Message, Row, Section } = ui;
  const lists = useHubData<{ lists: { id: string; name: string }[] }>(user, staffPath + 'email');
  const [audience, setAudience] = useState<Choice>();
  const [subject, setSubject] = useState('');
  const [content, setContent] = useState('');
  const [attachments, setAttachments] = useState<DocumentPicker.DocumentPickerAsset[]>([]);
  const [preview, setPreview] = useState<EmailPreview>();
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [deliveryId, setDeliveryId] = useState<string>();
  const [delivery, setDelivery] = useState<EmailDelivery>();
  const [deliveryMissing, setDeliveryMissing] = useState(false);
  const sending = useRef(false);
  const storageKey = 'church-commons.email-delivery.' + user.uid;

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(storageKey).then(value => { if (active && value) setDeliveryId(value); })
      .catch(() => { if (active) setNotice('Couldn’t load the previous email delivery from this phone.'); })
      .finally(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, [storageKey]);

  useEffect(() => {
    if (!deliveryId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function check() {
      try {
        const state = await hubRequest<EmailDelivery>(user, staffPath + 'email?id=' + encodeURIComponent(deliveryId!));
        if (!active) return;
        setDelivery(state);
        setDeliveryMissing(false);
        setNotice('');
        if (state.status !== 'sending') return;
      } catch (error) {
        if (!active) return;
        setDeliveryMissing(error instanceof HubRequestError && error.status === 404);
      }
      timer = setTimeout(() => void check(), 5000);
    }
    void check();
    return () => { active = false; clearTimeout(timer); };
  }, [deliveryId, user]);

  async function pickFiles() {
    setNotice('');
    try {
      const result = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true,
        type: ['application/pdf', 'image/*', 'text/*', 'application/msword', 'application/vnd.openxmlformats-officedocument.*', 'application/zip'] });
      if (result.canceled) return;
      const next = [...attachments, ...result.assets.filter(asset => !attachments.some(existing => existing.uri === asset.uri))];
      const limit = 1024 * 1024;
      if (next.length > 5 || next.some(file => (file.size ?? 0) > 5 * limit)
        || next.reduce((total, file) => total + (file.size ?? 0), 0) > 8 * limit) {
        setNotice('Use up to 5 files, 5 MB per file, and 8 MB total.');
        return;
      }
      setAttachments(next);
    } catch {
      setNotice('Couldn’t open the file picker.');
    }
  }

  async function review() {
    if (!audience) return;
    setBusy(true);
    setNotice('');
    try {
      const params = '?audience=' + audience.id + (audience.listId ? '&listId=' + encodeURIComponent(audience.listId) : '');
      setPreview(await hubRequest<EmailPreview>(user, staffPath + 'email' + params));
    } catch (error) {
      setNotice(staffMessage(error, 'Couldn’t check the recipient count.'));
    } finally {
      setBusy(false);
    }
  }

  async function send(test: boolean, existingId?: string) {
    if (!audience || !preview || sending.current) return;
    sending.current = true;
    setBusy(true);
    setNotice('');
    let id: string | undefined;
    try {
      const form = new FormData();
      form.append('action', test ? 'test' : 'send');
      form.append('subject', subject);
      form.append('content', content);
      form.append('audience', audience.id);
      if (audience.listId) form.append('listId', audience.listId);
      form.append('revision', preview.revision);
      if (attachments.length) {
        const uploadId = staffOperationId();
        const chunkSize = 700_000;
        for (const [file, attachment] of attachments.entries()) {
          const content = await new File(attachment.uri).base64();
          const parts = Math.ceil(content.length / chunkSize);
          const upload = (part: number) => hubRequest(user, staffPath + 'email?upload=chunk', {
            method: 'POST', body: JSON.stringify({
              id: uploadId, file, part, parts, name: attachment.name, mime: attachment.mimeType ?? 'application/octet-stream',
              data: content.slice(part * chunkSize, (part + 1) * chunkSize),
            }),
          });
          for (let part = 0; part < parts; part += 3) {
            await Promise.all(Array.from({ length: Math.min(3, parts - part) }, (_, index) => upload(part + index)));
          }
        }
        form.append('uploadId', uploadId);
      }
      if (!test) {
        id = existingId ?? staffOperationId();
        await AsyncStorage.setItem(storageKey, id);
        form.append('id', id);
      }
      await hubRequest(user, staffPath + 'email', { method: 'POST', body: form });
      if (test) setNotice('Test email sent to your Hub account.');
      else setDeliveryId(id);
    } catch (error) {
      const rejected = error instanceof HubRequestError && [400, 401, 403, 404, 409, 413].includes(error.status);
      if (id && rejected) {
        await AsyncStorage.removeItem(storageKey).catch(() => {});
        setDeliveryId(undefined);
        setDeliveryMissing(false);
      }
      if (id && !rejected) setDeliveryId(id);
      setNotice(staffMessage(error, 'Couldn’t confirm the send. Check the delivery status to avoid sending it twice.'));
      if (error instanceof HubRequestError && error.status === 409) setPreview(undefined);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  async function newEmail() {
    await AsyncStorage.removeItem(storageKey).catch(() => {});
    setDeliveryId(undefined);
    setDelivery(undefined);
    setDeliveryMissing(false);
    setAudience(undefined);
    setSubject('');
    setContent('');
    setAttachments([]);
    setPreview(undefined);
    setNotice('');
  }

  if (!ready) return <ActivityIndicator color={colors.accent} accessibilityLabel="Loading email tools" />;
  if (deliveryId) return <>
    <Message colors={colors}>{delivery?.status === 'sent' ? 'Email sent.'
      : delivery?.status === 'incomplete' ? 'Some messages were skipped or could not be sent.'
      : 'Checking delivery. You can leave this screen and return to check progress.'}</Message>
    {deliveryMissing && <Message colors={colors}>The Hub hasn’t confirmed this email yet.</Message>}
    {deliveryMissing && preview && <Button label="Retry this email" disabled={busy} colors={colors}
      onPress={() => void send(false, deliveryId)} />}
    {delivery && <Message colors={colors}>{delivery.sent} of {delivery.total} messages sent.</Message>}
    {notice && <Message colors={colors}>{notice}</Message>}
    {delivery && delivery.status !== 'sending' && <Button label="Write another email" colors={colors} onPress={() => void newEmail()} />}
  </>;

  const choices: Choice[] = [...emailAudiences, ...(lists.data?.lists ?? []).map(list => ({ id: 'list', label: list.name, listId: list.id }))];
  return <>
    {notice ? <Message colors={colors}>{notice}</Message> : null}
    {preview ? <>
      <Row title="Audience" detail={audience?.label} colors={colors} />
      <Message colors={colors}>{preview.count} eligible {preview.count === 1 ? 'recipient' : 'recipients'}</Message>
      {preview.suppressedCount > 0 && <Message colors={colors}>{preview.suppressedCount} unsubscribed addresses will be skipped.</Message>}
      <Section title={subject.trim()} colors={colors}><Message colors={colors}>{content.trim()}</Message></Section>
      {attachments.map(file => <Row key={file.uri} title={file.name} colors={colors} />)}
      <Button label="Send me a test" colors={colors} disabled={busy} onPress={() => void send(true)} />
      <Button label={busy ? 'Please wait…' : 'Send to ' + preview.count + ' recipients'} primary colors={colors}
        disabled={busy || !preview.count} onPress={() => Alert.alert('Send this email?', audience?.label, [
          { text: 'Cancel', style: 'cancel' }, { text: 'Send email', onPress: () => void send(false) },
        ])} />
      <Button label="Edit email" colors={colors} disabled={busy} onPress={() => setPreview(undefined)} />
    </> : <>
      <Section title="Recipients" colors={colors}>
        {choices.map(choice => <Button key={choice.listId ?? choice.id} label={choice.label} colors={colors} disabled={busy}
          selected={audience?.id === choice.id && audience?.listId === choice.listId} onPress={() => setAudience(choice)} />)}
        {lists.error && <Button label="Reload saved lists" colors={colors} onPress={() => void lists.reload()} />}
      </Section>
      <Field label="Subject" colors={colors} value={subject} onChange={setSubject} disabled={busy} />
      <Field label="Message" colors={colors} value={content} onChange={setContent} multiline disabled={busy} />
      {attachments.map(file => <Button key={file.uri} label={'Remove ' + file.name} colors={colors} disabled={busy}
        onPress={() => setAttachments(current => current.filter(item => item.uri !== file.uri))} />)}
      <Button label="Add attachments" colors={colors} disabled={busy || attachments.length >= 5} onPress={() => void pickFiles()} />
      <Button label={busy ? 'Checking recipients…' : 'Review email'} primary colors={colors}
        disabled={busy || !audience || !subject.trim() || !content.trim()} onPress={() => void review()} />
    </>}
  </>;
}

export function StaffLifeGroups<P extends StaffPalette>({ user, colors, ui, onBack }: StaffProps<P> & { onBack: () => void }) {
  const { Back, Button, Field, Message, Row } = ui;
  const result = useHubData<{ items: StaffLifeGroup[] }>(user, staffPath + 'life-groups');
  const [group, setGroup] = useState('');
  const [selected, setSelected] = useState('');
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const current = result.data?.items.find(item => item.id === group);
  const household = current?.households.find(item => item.id === selected);
  function back() {
    if (busy) return;
    if (household) setSelected('');
    else if (current) setGroup('');
    else onBack();
  }
  useStaffBack(Boolean(current), back);

  async function move(next: StaffLifeGroup) {
    if (!current || !household) return;
    setBusy(true);
    setNotice('');
    try {
      await hubRequest(user, staffPath + 'life-groups', { method: 'POST',
        body: JSON.stringify({ householdId: household.id, from: current.id, to: next.id }) });
      setSelected('');
      setNotice(household.name + ' moved to ' + next.name + '.');
      await result.reload();
    } catch (error) {
      setNotice(staffMessage(error, 'Couldn’t confirm the move. Reload the roster before trying again.'));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <Back label={household ? 'Back to roster' : current ? 'Back to Life Group rosters' : 'Back to staff tools'}
      colors={colors} disabled={busy} onPress={back} />
    {result.loading && !result.data && <ActivityIndicator color={colors.accent} accessibilityLabel="Loading Life Groups" />}
    {result.error && <Button label="Reload Life Groups" colors={colors} onPress={() => void result.reload()} />}
    {notice ? <Message colors={colors}>{notice}</Message> : null}
    {!current && result.data && (result.data.items.length ? result.data.items.map(item =>
      <Row key={item.id} title={item.name} detail={item.households.length + ' households'} colors={colors}
        action={() => { setGroup(item.id); setQuery(''); setNotice(''); }} />)
      : <Message colors={colors}>No active Life Groups to show.</Message>)}
    {current && !household && <>
      <Row title={current.name} colors={colors} />
      <Field label="Find a household" colors={colors} value={query} onChange={setQuery} disabled={busy} />
      {current.households.filter(item => item.name.toLowerCase().includes(query.trim().toLowerCase())).map(item =>
        <Row key={item.id} title={item.name} detail={item.leadsGroup ? 'Group leader household' : undefined} colors={colors}
          action={() => setSelected(item.id)} />)}
    </>}
    {current && household && <>
      <Row title={'Move ' + household.name} detail={'Currently in ' + current.name} colors={colors} />
      {household.leadsGroup ? <Message colors={colors}>Assign a different leader to this group on the website before moving this household.</Message>
        : result.data?.items.filter(item => item.id !== current.id).map(item =>
          <Button key={item.id} label={'Move to ' + item.name} colors={colors} disabled={busy} onPress={() =>
            Alert.alert('Move this household?', household.name + ' will move from ' + current.name + ' to ' + item.name + '.', [
              { text: 'Cancel', style: 'cancel' }, { text: 'Move household', onPress: () => void move(item) },
            ])} />)}
    </>}
  </>;
}
