import { useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import {
  ActivityIndicator, Alert, BackHandler, I18nManager, Image, KeyboardAvoidingView, Linking, Platform, Pressable,
  RefreshControl, ScrollView, Share, StatusBar, StyleSheet, Switch, Text, TextInput, View, useColorScheme,
  type KeyboardTypeOptions, type ScrollViewInstance, type ViewInstance,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as WebBrowser from 'expo-web-browser';
import Constants from 'expo-constants';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { WebView } from 'react-native-webview';
import * as ImagePicker from 'expo-image-picker';
import * as Notifications from 'expo-notifications';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {
  createUserWithEmailAndPassword, EmailAuthProvider, onAuthStateChanged, reauthenticateWithCredential, sendPasswordResetEmail, updatePassword,
  signInWithEmailAndPassword, signOut, type Auth, type User,
} from 'firebase/auth';
import { collection, doc, getDocFromServer, serverTimestamp, setDoc, type Firestore } from 'firebase/firestore';
import { DIRECTORY_URL } from '../src/lib/utils/directoryUrl';
import { GIVING_URL } from '../src/lib/utils/givingUrl';
import { announcementSpans, announcementText } from '../src/lib/utils/announcementText';
import { CHURCH_COMMONS_PRIVACY_PATH, CHURCH_COMMONS_SUPPORT_EMAIL } from '../src/lib/utils/churchCommonsPrivacy';
import { defaultEmailSubscriptions, readEmailSubscriptions } from '../src/lib/utils/emailPreferences';
import { getSignInErrorMessage } from '../src/lib/auth/signInError';
import { extractYouTubeVideoId, youtubeEmbedUrl } from '../src/lib/leadership/youtube';
import { groupFamilyResources, type FamilyResource } from '../src/types/familyResources';
import type { LeadershipLesson } from '../src/types/leadership';
import { getRoleCapabilities, type UserRole } from '../src/types/roles';
import { auth, db, hubRequest, origin, type Dashboard, type Media, type Prayer, type PrayerUpdate, type Profile } from './hub';
import { MemberCalendar, initialCalendarSelection } from './MemberCalendar';
import { StaffAttendance } from './StaffAttendance';
import { StaffCalendar } from './StaffCalendar';
import { StaffAnnouncement, StaffEmail, StaffLifeGroups } from './StaffTools';
import type { StaffControls } from './staffUI';
import { useHubData } from './useHubData';
import { disablePhoneAlerts, enablePhoneAlerts, phoneAlertsEnabled, rememberPhoneAlertOffer, shouldOfferPhoneAlerts } from './phoneAlerts';

const tabs = ['Home', 'Calendar', 'Prayer Board', 'Resources', 'More'] as const;
type Tab = typeof tabs[number];
type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];
const tabIcons: Record<Tab, IconName> = {
  Home: 'home-outline',
  Calendar: 'calendar-month-outline',
  'Prayer Board': 'heart-outline',
  Resources: 'book-open-variant-outline',
  More: 'dots-horizontal',
};
type Mode = 'signIn' | 'register' | 'reset';
type Session = { user: User; profile: Profile };

const palettes = {
  light: { background: '#FAF7F2', surface: '#FFFFFF', text: '#27363F', secondary: '#4E5F69', line: '#DED4C8', notice: '#F2E4D7', date: '#EEE7DB', accentSoft: '#F7EAE2', accent: '#9B3615', onAccent: '#FFFFFF' },
  dark: { background: '#172027', surface: '#222E36', text: '#F7F1E9', secondary: '#C1CDD4', line: '#48565F', notice: '#3E302B', date: '#332D2A', accentSoft: '#402F29', accent: '#FFAE89', onAccent: '#301507' },
};
type Palette = typeof palettes.light;

function Button({ label, onPress, colors, primary = false, disabled = false, expanded, selected, accessibilityLabel }: {
  label: string; onPress: () => void; colors: Palette; primary?: boolean; disabled?: boolean;
  expanded?: boolean; selected?: boolean; accessibilityLabel?: string;
}) {
  const filled = primary || selected === true;
  const centered = primary || selected !== undefined;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled, expanded, selected }} disabled={disabled}
      onPress={onPress} style={({ pressed }) => [
        styles.button, centered ? styles.centeredButton : styles.textButton,
        filled && { backgroundColor: colors.accent }, (pressed || disabled) && { opacity: 0.65 },
      ]}>
      <Text style={[
        styles.buttonText, centered && styles.centeredText, { color: filled ? colors.onAccent : colors.accent },
      ]}>{label}</Text>
    </Pressable>
  );
}

function Heading({ children, colors }: { children: ReactNode; colors: Palette }) {
  return <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>{children}</Text>;
}

function BackButton({ label, colors, onPress, disabled = false }: {
  label: string; colors: Palette; onPress: () => void; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
    onPress={onPress} disabled={disabled}
    style={({ pressed }) => [styles.backButton, { backgroundColor: colors.accentSoft }, (pressed || disabled) && styles.pressed]}>
    <DecorativeIcon name={I18nManager.isRTL ? 'arrow-right' : 'arrow-left'} color={colors.accent} size={24} />
  </Pressable>;
}

function Message({ children, colors }: { children: ReactNode; colors: Palette }) {
  return <Text accessibilityLiveRegion="polite" style={[styles.body, { color: colors.secondary }]}>{children}</Text>;
}

function Toggle({ label, value, onChange, colors, disabled }: {
  label: string; value: boolean; onChange: (value: boolean) => void; colors: Palette; disabled: boolean;
}) {
  return <View style={styles.toggle}>
    <Text accessible={false} style={[styles.label, styles.fill, { color: colors.text }]}>{label}</Text>
    <Switch accessibilityLabel={label} value={value} onValueChange={onChange} disabled={disabled} />
  </View>;
}

function showLink(url: string, allowHttp = false) {
  if (!url.startsWith('https://') && !(allowHttp && url.startsWith('http://'))) return;
  void WebBrowser.openBrowserAsync(url).catch(() => Alert.alert('Couldn’t open the link', 'Please try again.'));
}

function openEmail(value: string, subject?: string) {
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    const query = subject ? '?subject=' + encodeURIComponent(subject) : '';
    void Linking.openURL('mailto:' + encodeURIComponent(value) + query).catch(() => Alert.alert('Couldn’t open email', value));
  }
}

function shareApp() {
  const title = 'The Church Commons';
  const message = [
    'The Church Commons is the member app for Sioux Falls Church of Christ.',
    'iPhone: https://apps.apple.com/app/id6841685833',
    'Android: https://play.google.com/store/apps/details?id=org.thechurchcommons.hub',
  ].join('\n');
  void Share.share({ title, message }, { subject: title })
    .catch(() => Alert.alert('Couldn’t share the app', 'Please try again.'));
}

function openPhone(value: string) {
  const number = value.replace(/[^+0-9]/g, '');
  if (number) void Linking.openURL('tel:' + number).catch(() => Alert.alert('Couldn’t start the call', value));
}

function website(path: string) {
  if (origin) showLink(origin + path);
}

function SignIn({ colors, firebaseAuth, firestore, feedback }: {
  colors: Palette; firebaseAuth: Auth; firestore: Firestore; feedback: string;
}) {
  const [mode, setMode] = useState<Mode>('signIn');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const fieldStyle = [styles.input, { color: colors.text, borderColor: colors.line, backgroundColor: colors.surface }];
  const title = mode === 'register' ? 'Request member access' : mode === 'reset' ? 'Reset password' : 'Member sign in';

  function changeMode(next: Mode) {
    setMode(next);
    setMessage('');
    setPassword('');
  }

  async function submit() {
    const address = email.trim();
    if (!address || (mode !== 'reset' && !password) || (mode === 'register' && !name.trim())) {
      setMessage('Fill in the fields above and try again.');
      return;
    }
    if (mode === 'register' && password.length < 6) {
      setMessage('Use at least six characters for your password.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      if (mode === 'signIn') {
        if (firebaseAuth.currentUser) await signOut(firebaseAuth);
        await signInWithEmailAndPassword(firebaseAuth, address, password);
        setPassword('');
      } else if (mode === 'reset') {
        try {
          await sendPasswordResetEmail(firebaseAuth, address);
        } catch (error) {
          if ((error as { code?: string }).code !== 'auth/user-not-found') throw error;
        }
        setMessage('If an account uses that email, you’ll receive a password reset link.');
      } else {
        const { user } = await createUserWithEmailAndPassword(firebaseAuth, address, password);
        try {
          await setDoc(doc(firestore, 'users', user.uid), {
            uid: user.uid,
            email: user.email,
            displayName: name.trim(),
            isAdmin: false,
            approvalStatus: 'pending',
            role: 'user',
            notificationsEnabled: false,
            emailSubscriptions: defaultEmailSubscriptions,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } finally {
          await signOut(firebaseAuth);
        }
        changeMode('signIn');
        setMessage('Your request was sent. You can sign in after church staff approve it.');
      }
    } catch (error) {
      setMessage(mode === 'signIn' ? getSignInErrorMessage(error) : 'We couldn’t finish that request. Check your information and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.signIn}>
        {mode !== 'signIn' && <BackButton label="Back to sign in" onPress={() => changeMode('signIn')} colors={colors} disabled={busy} />}
        <Image source={require('../public/images/sfcoc-logo.png')} style={styles.logo} resizeMode="contain" accessible={false} />
        <Text style={[styles.body, { color: colors.secondary }]}>Sioux Falls Church of Christ</Text>
        <Heading colors={colors}>{title}</Heading>
        {mode === 'register' && <Message colors={colors}>Church staff will review your request before you can sign in.</Message>}
        {mode === 'register' && <View style={styles.field}>
          <Text style={[styles.label, { color: colors.text }]}>Full name</Text>
          <TextInput accessibilityLabel="Full name" value={name} onChangeText={setName} autoComplete="name" style={fieldStyle} />
        </View>}
        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.text }]}>Email address</Text>
          <TextInput accessibilityLabel="Email address" value={email} onChangeText={setEmail} autoComplete="email" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} style={fieldStyle} />
        </View>
        {mode !== 'reset' && <MemberField key={mode} label="Password" value={password} onChange={setPassword}
          colors={colors} disabled={busy} secureTextEntry autoComplete={mode === 'register' ? 'new-password' : 'current-password'} />}
        {(message || (mode === 'signIn' && feedback)) ? <Message colors={colors}>{message || feedback}</Message> : null}
        <Button label={busy ? 'Please wait…' : mode === 'reset' ? 'Send reset link' : mode === 'register' ? 'Send request' : 'Sign in'} onPress={() => void submit()} colors={colors} primary disabled={busy} />
        {mode === 'signIn' ? <>
          <Button label="Forgot password?" onPress={() => changeMode('reset')} colors={colors} disabled={busy} />
          <Button label="Request member access" onPress={() => changeMode('register')} colors={colors} disabled={busy} />
        </> : null}
        <Button label="Privacy policy" onPress={() => website(CHURCH_COMMONS_PRIVACY_PATH)} colors={colors} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Row({ title, detail, action, colors, role = 'button' }: {
  title: string; detail?: string; action?: () => void; colors: Palette; role?: 'button' | 'link';
}) {
  const content = <>
    <Text style={[styles.rowTitle, { color: action ? colors.accent : colors.text }]}>{title}</Text>
    {detail ? <Message colors={colors}>{detail}</Message> : null}
  </>;
  const style = [styles.row, { borderColor: colors.line }];
  return action
    ? <Pressable accessibilityRole={role} onPress={action} style={style}>{content}</Pressable>
    : <View style={style}>{content}</View>;
}

function Section({ title, colors, children }: { title: string; colors: Palette; children: ReactNode }) {
  return <View style={styles.section}>
    <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.text }]}>{title}</Text>
    <View style={{ borderTopColor: colors.line, borderTopWidth: StyleSheet.hairlineWidth }}>{children}</View>
  </View>;
}

function prayerDate(timestamp: number) {
  return timestamp ? new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
}

type PrayerNotification = { requestId: string; updateId?: string; notificationId: string };

function PrayerCard({ prayer, user, reload, colors, administrator, notification, locateUpdate }: {
  prayer: Prayer;
  user: User;
  reload: () => void;
  colors: Palette;
  administrator: boolean;
  notification?: PrayerNotification;
  locateUpdate: (element: ViewInstance) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [descriptionOverflows, setDescriptionOverflows] = useState(false);
  const [updates, setUpdates] = useState<PrayerUpdate[]>();
  const [updatesOpen, setUpdatesOpen] = useState(Boolean(notification));
  const [loadingUpdates, setLoadingUpdates] = useState(false);
  const [updatesError, setUpdatesError] = useState('');
  const focusedUpdate = useRef<ViewInstance>(null);
  const didLocate = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [editingUpdate, setEditingUpdate] = useState(false);
  const [updateText, setUpdateText] = useState('');
  const [editingUpdateId, setEditingUpdateId] = useState<string>();
  const [archiveAfter, setArchiveAfter] = useState(false);
  const base = '/api/prayer-requests/' + encodeURIComponent(prayer.id);

  const mayManage = prayer.canManage && prayer.type === 'prayer' && prayer.approvalStatus === 'approved';
  const showUpdates = mayManage || (prayer.updateCount > 0 && prayer.status === 'active');
  const loadUpdates = useCallback(async () => {
    setLoadingUpdates(true);
    setUpdatesError('');
    try {
      const result = await hubRequest<{ updates: PrayerUpdate[] }>(user, base + '/updates');
      setUpdates(result.updates);
    } catch {
      setUpdatesError('We couldn’t load updates.');
    } finally {
      setLoadingUpdates(false);
    }
  }, [base, user]);

  useEffect(() => {
    if (notification && showUpdates) void loadUpdates();
  }, [loadUpdates, notification, showUpdates]);

  function openUpdates() {
    setUpdatesOpen(true);
    if (!loadingUpdates && prayer.updateCount > 0) void loadUpdates();
  }

  async function act(action: 'follow' | 'prayed') {
    setBusy(true);
    setError('');
    try {
      await hubRequest(user, base + '/' + action, { method: action === 'follow' && prayer.isFollowing ? 'DELETE' : 'POST' });
      reload();
    } catch {
      setError('We couldn’t complete that action. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function publishUpdate() {
    if (!updateText.trim()) {
      setError('Enter an update before posting.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const path = editingUpdateId ? '/updates/' + encodeURIComponent(editingUpdateId) : '/updates';
      const result = await hubRequest<{ update: PrayerUpdate }>(user, base + path, {
        method: editingUpdateId ? 'PATCH' : 'POST',
        body: JSON.stringify({ text: updateText.trim(), archiveAfter: !editingUpdateId && archiveAfter }),
      });
      if (editingUpdateId) setUpdates(current => current?.map(update => update.id === editingUpdateId ? result.update : update));
      else if (!updates && prayer.updateCount > 0) await loadUpdates();
      else setUpdates(current => [result.update, ...(current ?? [])]);
      setUpdateText('');
      setEditingUpdate(false);
      setEditingUpdateId(undefined);
      setArchiveAfter(false);
      reload();
    } catch {
      setError('We couldn’t confirm the update. Check for it before trying again.');
    } finally {
      setBusy(false);
    }
  }

  function confirmArchive(action: 'archive' | 'restore') {
    const restoring = action === 'restore';
    Alert.alert(restoring ? 'Restore this request?' : 'Archive this request?',
      restoring ? 'It will move back to the active Prayer Board.' : 'Followers will be notified.', [
      { text: 'Cancel', style: 'cancel' },
      { text: restoring ? 'Restore' : 'Archive', onPress: async () => {
        setBusy(true);
        setError('');
        try {
          await hubRequest(user, base, { method: 'PATCH', body: JSON.stringify({ action }) });
          reload();
        } catch {
          setError(restoring ? 'We couldn’t restore this request.' : 'We couldn’t archive this request.');
        } finally {
          setBusy(false);
        }
      } },
    ]);
  }

  function confirmDeleteUpdate(update: PrayerUpdate) {
    Alert.alert('Delete this update?', 'This update will be permanently removed.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        setBusy(true);
        setError('');
        try {
          await hubRequest(user, base + '/updates/' + encodeURIComponent(update.id), { method: 'DELETE' });
          setUpdates(current => current?.filter(item => item.id !== update.id));
          reload();
        } catch {
          setError('We couldn’t delete this update. Please try again.');
        } finally {
          setBusy(false);
        }
      } },
    ]);
  }

  const targetUpdateId = notification && updates?.length
    ? (updates.some(item => item.id === notification.updateId) ? notification.updateId : updates[0].id)
    : undefined;
  const isPraise = prayer.type === 'praise';
  const byline = [prayer.isAnonymous ? 'Anonymous' : prayer.author.name, prayerDate(prayer.dateCreated)].filter(Boolean).join(' · ');
  const updateCount = updates?.length ?? prayer.updateCount;

  return <View style={[styles.prayer, { backgroundColor: colors.surface, borderColor: colors.line }]}>
    <View style={styles.prayerContent}>
      <View style={styles.prayerHeading}>
        <Text accessibilityRole="header" style={[styles.prayerTitle, { color: colors.text }]}>{prayer.title}</Text>
        <Text style={[styles.prayerMetadata, { color: colors.secondary }]}>
          {[isPraise ? 'Praise report' : 'Prayer request', byline].filter(Boolean).join(' · ')}
        </Text>
        {prayer.approvalStatus !== 'approved' ? <Message colors={colors}>{prayer.approvalStatus === 'pending' ? 'Awaiting staff approval' : 'Not approved'}</Message> : null}
        {prayer.status === 'archived' ? <Message colors={colors}>Archived</Message> : null}
      </View>
      <View style={styles.prayerReading}>
        <Text accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={[styles.prayerBody, styles.prayerTextMeasurement]}
          onTextLayout={event => setDescriptionOverflows(event.nativeEvent.lines.length > 3)}
        >{prayer.description}</Text>
        <Text
          numberOfLines={expanded ? undefined : 3}
          style={[styles.prayerBody, { color: colors.text }]}
        >{prayer.description}</Text>
        {descriptionOverflows ? <Button label={expanded ? 'See less' : 'See more'} colors={colors} expanded={expanded} onPress={() => setExpanded(!expanded)} /> : null}
      </View>
      <View style={styles.prayerActions}>
        {prayer.approvalStatus === 'approved' && prayer.status === 'active' ? <Button
          label={`${isPraise ? 'I gave thanks' : 'I prayed'} (${prayer.prayerCount})`}
          primary colors={colors} disabled={busy} onPress={() => void act('prayed')} /> : null}
        {(prayer.canFollow || prayer.isFollowing) && prayer.approvalStatus === 'approved' ? <Button label={prayer.isFollowing ? 'Unfollow' : 'Follow'} colors={colors} disabled={busy} onPress={() => void act('follow')} /> : null}
      </View>
      {mayManage ? <Button label={prayer.status === 'archived' ? 'Restore request' : 'Archive request'} colors={colors}
        disabled={busy || editingUpdate} onPress={() => confirmArchive(prayer.status === 'archived' ? 'restore' : 'archive')} /> : null}
      {error && !editingUpdate ? <Message colors={colors}>{error}</Message> : null}
    </View>
    {showUpdates ? <View style={[styles.prayerUpdates, { borderTopColor: colors.line, backgroundColor: colors.background }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: updatesOpen, disabled: editingUpdate }}
        disabled={editingUpdate}
        onPress={() => updatesOpen ? setUpdatesOpen(false) : openUpdates()}
        style={({ pressed }) => [styles.prayerUpdatesHeading, pressed && styles.pressed]}
      >
        <Text style={[styles.prayerUpdatesTitle, { color: colors.text }]}>Updates ({updateCount})</Text>
        <DecorativeIcon name={updatesOpen ? 'chevron-up' : 'chevron-down'} color={colors.accent} size={22} />
      </Pressable>
      {updatesOpen ? <>
        {loadingUpdates ? <ActivityIndicator color={colors.accent} accessibilityLabel="Loading prayer updates" /> : null}
        {updatesError ? <>
          <Message colors={colors}>{updatesError}</Message>
          <Button label="Try again" colors={colors} onPress={() => void loadUpdates()} />
        </> : null}
        {!loadingUpdates && !updatesError && updateCount === 0 ? <Message colors={colors}>No updates yet.</Message> : null}
        {updates?.map(update => {
          const focused = update.id === targetUpdateId;
          const metadata = [prayerDate(update.createdAt), update.authorName].filter(Boolean).join(' · ');
          return <View key={update.id} ref={focused ? focusedUpdate : undefined} collapsable={false}
            onLayout={focused ? () => {
              if (didLocate.current || !focusedUpdate.current) return;
              didLocate.current = true;
              locateUpdate(focusedUpdate.current);
            } : undefined}
            style={[styles.prayerUpdate, { borderTopColor: colors.line }]}>
            {metadata ? <Text style={[styles.prayerMetadata, { color: colors.secondary }]}>{metadata}</Text> : null}
            <Text style={[styles.prayerBody, { color: colors.text }]}>{update.text}</Text>
            {administrator || update.authorId === user.uid ? <View style={styles.prayerActions}>
              <Button label="Edit update" colors={colors} disabled={busy || editingUpdate} onPress={() => {
                setError('');
                setEditingUpdateId(update.id);
                setUpdateText(update.text);
                setEditingUpdate(true);
              }} />
              <Button label="Delete update" colors={colors} disabled={busy || editingUpdate} onPress={() => confirmDeleteUpdate(update)} />
            </View> : null}
          </View>;
        })}
      </> : null}
      {editingUpdate ? <View style={styles.prayerEditor}>
        <Text style={[styles.prayerUpdatesTitle, { color: colors.text }]}>{editingUpdateId ? 'Edit update' : 'Add an update'}</Text>
        <TextInput accessibilityLabel="Prayer request update" placeholder="Write an update" placeholderTextColor={colors.secondary}
          value={updateText} onChangeText={setUpdateText} maxLength={3000} multiline editable={!busy}
          style={[styles.input, { color: colors.text, borderColor: colors.line, backgroundColor: colors.surface, minHeight: 100, textAlignVertical: 'top' }]} />
        {!editingUpdateId ? <Toggle label="Archive after posting" value={archiveAfter} onChange={setArchiveAfter} colors={colors} disabled={busy} /> : null}
        {error ? <Message colors={colors}>{error}</Message> : null}
        <View style={styles.prayerActions}>
          <Button label={editingUpdateId ? 'Save changes' : 'Post update'} colors={colors} primary disabled={busy || loadingUpdates} onPress={() => void publishUpdate()} />
          <Button label="Cancel" colors={colors} disabled={busy} onPress={() => {
            setEditingUpdate(false);
            setEditingUpdateId(undefined);
            setUpdateText('');
            setArchiveAfter(false);
            setError('');
          }} />
        </View>
      </View> : mayManage ? <Button label="Add update" colors={colors} disabled={busy} onPress={() => {
        setError('');
        if (!updatesOpen) openUpdates();
        setEditingUpdate(true);
      }} /> : null}
    </View> : null}
  </View>;
}

type PrayerBoardView = 'active' | 'following' | 'mine';
type PrayerBoardActions = { refresh: () => Promise<void>; returnToList: () => void; handleBack: () => boolean };
const PRAYER_SUBMISSION_NOTICE_MS = 5000;

function PrayerBoard({ user, colors, notification, administrator, scrollToUpdate, actionsRef }: {
  user: User;
  colors: Palette;
  notification?: PrayerNotification;
  administrator: boolean;
  scrollToUpdate: (offset: number) => void;
  actionsRef: Ref<PrayerBoardActions>;
}) {
  const [view, setView] = useState<PrayerBoardView>(notification ? 'following' : 'active');
  const [activeNotification, setActiveNotification] = useState(notification);
  const boardContent = useRef<ViewInstance>(null);
  const [compose, setCompose] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [praise, setPraise] = useState(false);
  const [anonymous, setAnonymous] = useState(false);
  const [staffOnly, setStaffOnly] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [submissionNotice, setSubmissionNotice] = useState('');
  const result = useHubData<{ requests: Prayer[] }>(user, '/api/prayer-requests?view=' + view + (view === 'following' ? '&includeArchived=true' : ''));
  const returnToList = useCallback(() => {
    setCompose(false);
    setFormError('');
  }, []);
  useImperativeHandle(actionsRef, () => ({
    refresh: result.reload,
    returnToList,
    handleBack: () => {
      if (!compose) return false;
      if (!saving) returnToList();
      return true;
    },
  }), [compose, result.reload, returnToList, saving]);

  useEffect(() => {
    if (!submissionNotice) return;
    const timeout = setTimeout(() => setSubmissionNotice(''), PRAYER_SUBMISSION_NOTICE_MS);
    return () => clearTimeout(timeout);
  }, [submissionNotice]);

  function selectView(nextView: PrayerBoardView) {
    setActiveNotification(undefined);
    setView(nextView);
  }

  async function post() {
    if (!title.trim() || !description.trim()) {
      setFormError('Enter a title and details before submitting.');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      const response = await hubRequest<{ request: { approvalStatus: string } }>(user, '/api/prayer-requests', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(), description: description.trim(), type: praise ? 'praise' : 'prayer',
          isAnonymous: anonymous, isAdminOnly: staffOnly,
        }),
      });
      setCompose(false);
      setTitle('');
      setDescription('');
      setPraise(false);
      setAnonymous(false);
      setStaffOnly(false);
      setSubmissionNotice(response.request.approvalStatus === 'pending' ? 'Submitted for church staff review.' : 'Posted to the Prayer Board.');
      void result.reload();
    } catch {
      setFormError('We couldn’t confirm your submission. Check the Prayer Board before trying again.');
    } finally {
      setSaving(false);
    }
  }

  const inputStyle = [styles.input, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.line }];
  if (compose) return <>
    <BackButton label="Back to prayer requests" colors={colors} disabled={saving} onPress={returnToList} />
    <Heading colors={colors}>{praise ? 'Share a praise report' : 'Request prayer'}</Heading>
    <Button label={praise ? 'Switch to prayer request' : 'Switch to praise report'} colors={colors} disabled={saving} onPress={() => setPraise(!praise)} />
    <Text style={[styles.label, { color: colors.text }]}>Title</Text>
    <TextInput accessibilityLabel="Title" value={title} onChangeText={setTitle} maxLength={160} editable={!saving} style={inputStyle} />
    <Text style={[styles.label, { color: colors.text }]}>Details</Text>
    <TextInput accessibilityLabel="Details" value={description} onChangeText={setDescription} maxLength={4000} multiline editable={!saving} style={[inputStyle, { minHeight: 120, textAlignVertical: 'top' }]} />
    <Toggle label="Post anonymously" value={anonymous} onChange={setAnonymous} colors={colors} disabled={saving} />
    <Toggle label="Share only with church administrators" value={staffOnly} onChange={setStaffOnly} colors={colors} disabled={saving} />
    {formError ? <Message colors={colors}>{formError}</Message> : null}
    <Button label={saving ? 'Submitting…' : 'Submit'} primary colors={colors} disabled={saving} onPress={() => void post()} />
  </>;

  const requests = result.data?.requests ?? [];
  const focused = requests.find(request => request.id === activeNotification?.requestId);
  const visible = focused ? [focused, ...requests.filter(request => request.id !== focused.id)] : requests;
  return <View ref={boardContent} collapsable={false} style={styles.prayerBoardContent}>
    <Button label="Add prayer request or praise report" primary colors={colors} disabled={saving}
      onPress={() => { setSubmissionNotice(''); setCompose(true); }} />
    {submissionNotice ? <Message colors={colors}>{submissionNotice}</Message> : null}
    <View style={styles.actions}>
      <Button label="All requests" selected={view === 'active'} colors={colors} onPress={() => selectView('active')} />
      <Button label="Following" selected={view === 'following'} colors={colors} onPress={() => selectView('following')} />
      <Button label="My requests" selected={view === 'mine'} colors={colors} onPress={() => selectView('mine')} />
    </View>
    {result.loading && !result.data ? <ActivityIndicator style={styles.contentLoading} color={colors.accent} accessibilityLabel="Loading prayer requests" />
      : result.error ? <Button label="Try loading prayer requests again" colors={colors} onPress={() => void result.reload()} />
      : visible.length ? visible.map(prayer => <PrayerCard key={prayer.id} prayer={prayer} user={user} colors={colors}
        administrator={administrator} reload={() => void result.reload()} notification={prayer.id === focused?.id ? activeNotification : undefined}
        locateUpdate={element => {
          if (boardContent.current) element.measureLayout(boardContent.current, (_x, y) => scrollToUpdate(y), () => {});
        }} />)
      : <Message colors={colors}>{view === 'following' ? 'You aren’t following any requests.' : view === 'mine' ? 'You haven’t posted a request yet.' : 'There are no active requests.'}</Message>}
  </View>;
}

const memberSections = {
  bulletins: { title: 'Bulletins', api: '/api/member/mobile/bulletins' },
  'lesson-notes': { title: 'Lesson notes', api: '/api/member/mobile/lesson-notes' },
  directory: { title: 'Directory', api: '/api/member/mobile/directory' },
  'service-roles': { title: 'Sunday service roles', api: '/api/member/mobile/service-roles' },
  'service-history': { title: 'Past service assignments', api: '/api/member/mobile/service-history' },
  sermons: { title: 'Sermons', api: '/api/member/mobile/sermons' },
  volunteer: { title: 'Volunteer opportunities', api: '/api/member/volunteer-opportunities?view=mobile' },
} as const;
type MemberSection = keyof typeof memberSections;
type MemberSectionSelection =
  | { name: 'announcements'; item?: string; fromList?: boolean }
  | { name: MemberSection | 'settings' | 'giving' | 'leadership' | 'family-resources' | 'life-groups' | 'staff'; item?: string };
type MemberItem = {
  id: string;
  title: string;
  detail?: string;
  body?: string;
  url?: string;
  phone?: string;
  dateKey?: string;
  startDate?: number;
  allDay?: boolean;
  description?: string;
  location?: string;
  dateTime?: number;
  youtubeVideoId?: string;
  pdfUrl?: string;
  address?: string;
  photoURL?: string;
  family?: { name: string; relationship: string; birthday: string }[];
  contactEmail?: string;
  contactPhone?: string;
  maxVolunteers?: number;
  currentVolunteers?: number;
  volunteers?: { id: string; name: string }[];
  status?: 'open' | 'closed';
};

type LifeGroupItem = {
  id: string;
  title: string;
  detail?: string;
  body?: string;
  leaderName?: string;
  meetingDay?: string;
  meetingTime?: string;
  meetingLocation?: string;
  description?: string;
  households?: { name: string; members: { name: string; phone?: string }[] }[];
  url?: string;
  resourceType?: 'memberResource' | 'curriculum';
};

function LifeGroupRow({ group, colors, expanded, separated, onPress }: {
  group: LifeGroupItem;
  colors: Palette;
  expanded: boolean;
  separated: boolean;
  onPress: () => void;
}) {
  const meetingTime = [group.meetingDay, group.meetingTime].filter(Boolean).join(' at ');
  const legacy = group.leaderName === undefined;
  const description = legacy ? group.body : group.description;
  const households = group.households ?? [];
  const detail = [legacy ? group.detail : meetingTime, group.meetingLocation, group.leaderName && `Led by ${group.leaderName}`].filter(Boolean);
  const hasDetails = Boolean(description || households.length);
  const summary = <>
    <View style={styles.expandableRowText}>
      <Text style={[styles.lifeGroupName, { color: colors.text }]}>{group.title || 'Life Group'}</Text>
      {detail.map((line, index) => <Text key={index} style={[styles.homeDetail, { color: colors.secondary }]}>{line}</Text>)}
    </View>
    {hasDetails ? <DecorativeIcon name={expanded ? 'chevron-up' : 'chevron-down'} color={colors.accent} size={22} /> : null}
  </>;

  return <View style={separated && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line }}>
    {hasDetails ? <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={onPress}
      style={({ pressed }) => [styles.expandableRow, pressed && styles.pressed]}>{summary}</Pressable>
      : <View style={styles.expandableRow}>{summary}</View>}
    {hasDetails && expanded ? <View style={[styles.expandableRowDetails, { backgroundColor: colors.background }]}>
      {description ? <Text style={[styles.body, { color: colors.text }]}>{description}</Text> : null}
      {households.length ? <>
        <Text accessibilityRole="header" style={[styles.rowTitle, { color: colors.text }]}>Households</Text>
        {households.map((household, index) => <View key={index} style={styles.lifeGroupHousehold}>
          <Text style={[styles.resourceTitle, { color: colors.text }]}>{household.name || 'Household'}</Text>
          {household.members.map((person, personIndex) => person.phone
            ? <Row key={personIndex} title={person.name} detail={person.phone} colors={colors}
              action={() => openPhone(person.phone!)} />
            : <Text key={personIndex} style={[styles.homeDetail, { color: colors.secondary }]}>{person.name}</Text>)}
        </View>)}
      </> : null}
    </View> : null}
  </View>;
}

function LifeGroupsView({ user, colors }: { user: User; colors: Palette }) {
  const result = useHubData<{ items: LifeGroupItem[] }>(user, '/api/member/mobile/life-groups');
  const [expanded, setExpanded] = useState<string>();
  if (result.loading && !result.data) return <View style={styles.loadingRow}>
    <ActivityIndicator color={colors.accent} />
    <Message colors={colors}>Loading Life Groups…</Message>
  </View>;
  if (result.error) return <>
    <Message colors={colors}>We couldn’t load Life Groups.</Message>
    <Button label="Try again" colors={colors} onPress={() => void result.reload()} />
  </>;

  const items = result.data?.items ?? [];
  const groups = items.filter(item => !item.url);
  const documents = items.filter(item => item.url?.startsWith('https://'));
  const isCurriculum = (item: LifeGroupItem) => item.resourceType === 'curriculum' || item.detail === 'Leader curriculum';
  const documentSections = [
    { title: 'Member resources', items: documents.filter(item => !isCurriculum(item)) },
    { title: 'Leader curriculum', items: documents.filter(isCurriculum) },
  ];

  return <>
    {groups.length ? <View style={[styles.resourceList, { backgroundColor: colors.surface, borderColor: colors.line }]}>
      {groups.map((group, index) => <LifeGroupRow key={group.id} group={group} colors={colors} expanded={expanded === group.id} separated={index > 0}
        onPress={() => setExpanded(current => current === group.id ? undefined : group.id)} />)}
    </View> : <Message colors={colors}>No active Life Groups are listed yet.</Message>}
    {documentSections.filter(section => section.items.length).map(section => <Section key={section.title} title={section.title} colors={colors}>
      {section.items.map(item => <Row key={item.id} title={item.title} colors={colors} action={() => showLink(item.url!)} />)}
    </Section>)}
  </>;
}

function eventLabel(date: number, allDay?: boolean, dateKey?: string) {
  const when = dateKey ? new Date(dateKey + 'T12:00:00') : new Date(date);
  const options: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' };
  if (!allDay) Object.assign(options, { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' });
  return when.toLocaleString('en-US', options) + (allDay ? ' · All day' : '');
}

type Announcement = { id: string; title: string; detail?: string; createdAt?: number; body?: string };

function AnnouncementScreen({ user, colors, itemId, backLabel, onBack, onOpen }: {
  user: User;
  colors: Palette;
  itemId?: string;
  backLabel: string;
  onBack: () => void;
  onOpen: (id: string) => void;
}) {
  const result = useHubData<{ items: Announcement[] }>(user, '/api/member/mobile/announcements');
  const [refreshing, setRefreshing] = useState(false);
  const list = useRef<ScrollViewInstance>(null);
  const offset = useRef(0);
  const restoreOffset = useRef<number | undefined>(undefined);
  const items = result.data?.items ?? [];
  const current = items.find(item => item.id === itemId);
  const formatMetadata = (item: Announcement) =>
    [item.detail, item.createdAt ? prayerDate(item.createdAt) : ''].filter(Boolean).join(' · ');
  const currentMetadata = current ? formatMetadata(current) : '';

  async function refresh() {
    setRefreshing(true);
    try {
      await result.reload();
    } finally {
      setRefreshing(false);
    }
  }

  if (itemId) return <ScrollView key={itemId} contentContainerStyle={styles.page}>
    <BackButton label={backLabel} colors={colors} onPress={onBack} />
    {current ? <>
      <View style={styles.announcementHeading}>
        <Heading colors={colors}>{current.title}</Heading>
        {currentMetadata ? <Text style={[styles.homeDetail, { color: colors.secondary }]}>{currentMetadata}</Text> : null}
      </View>
      {current.body ? <Text style={[styles.announcementBody, { color: colors.text }]}>
        {announcementSpans(current.body).map(({ text, url }, index) => url
          ? <Text key={index} accessibilityRole="link" onPress={() => showLink(url, true)}
              style={{ color: colors.accent, textDecorationLine: 'underline' }}>{text}</Text>
          : text)}
      </Text> : null}
    </> : result.loading ? <ActivityIndicator color={colors.accent} accessibilityLabel="Loading announcement" />
      : result.error ? <>
        <Message colors={colors}>We couldn’t load this announcement.</Message>
        <Button label="Try again" colors={colors} onPress={() => void result.reload()} />
      </> : <Message colors={colors}>This announcement is no longer available.</Message>}
  </ScrollView>;

  return <ScrollView key="announcements" ref={list} contentContainerStyle={styles.page}
    onScroll={event => { offset.current = event.nativeEvent.contentOffset.y; }} scrollEventThrottle={16}
    onContentSizeChange={() => {
      if (!list.current || restoreOffset.current === undefined || !result.data) return;
      list.current.scrollTo({ y: restoreOffset.current, animated: false });
      restoreOffset.current = undefined;
    }}
    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()}
      tintColor={colors.accent} colors={[colors.accent]} progressBackgroundColor={colors.surface} />}>
    <BackButton label={backLabel} colors={colors} onPress={onBack} />
    <Heading colors={colors}>Announcements</Heading>
    {result.loading && !result.data ? <ActivityIndicator color={colors.accent} accessibilityLabel="Loading announcements" /> : null}
    {result.error ? <>
      <Message colors={colors}>We couldn’t load announcements.</Message>
      <Button label="Try again" colors={colors} onPress={() => void result.reload()} />
    </> : null}
    {!result.loading && !result.error && items.length === 0 ? <Message colors={colors}>No announcements have been posted yet.</Message> : null}
    {items.length ? <View style={[styles.resourceList, { borderColor: colors.line, backgroundColor: colors.surface }]}>
      {items.map((item, index) => {
        const metadata = formatMetadata(item);
        const body = item.body ? announcementText(item.body).replace(/\s+/g, ' ') : '';
        const preview = body.length > 180 ? body.slice(0, 180).replace(/\s+\S*$/, '') + '…' : body;
        return <Pressable key={item.id} accessibilityRole="button" onPress={() => {
          restoreOffset.current = Math.max(0, offset.current);
          onOpen(item.id);
        }} style={({ pressed }) => [
          styles.expandableRow, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
          pressed && styles.pressed,
        ]}>
          <View style={styles.expandableRowText}>
            <Text style={[styles.rowTitle, { color: colors.text }]}>{item.title}</Text>
            {metadata ? <Text style={[styles.homeDetail, { color: colors.secondary }]}>{metadata}</Text> : null}
            {preview ? <Text numberOfLines={2} style={[styles.homeDetail, { color: colors.secondary }]}>{preview}</Text> : null}
          </View>
          <DecorativeIcon name={I18nManager.isRTL ? 'chevron-left' : 'chevron-right'} color={colors.accent} size={22} />
        </Pressable>;
      })}
    </View> : null}
  </ScrollView>;
}

function MemberSectionList({ section, user, colors, initialId, onExpandedChange, header }: {
  section: MemberSection; user: User; colors: Palette; initialId?: string; onExpandedChange?: (id?: string) => void;
  header: ReactNode;
}) {
  const [showServiceHistory, setShowServiceHistory] = useState(false);
  const definition = memberSections[showServiceHistory && section === 'service-roles' ? 'service-history' : section];
  const result = useHubData<{ items?: MemberItem[]; lessons?: MemberItem[]; photoUpload?: PhotoUpload }>(user, definition.api);
  const [search, setSearch] = useState('');
  const [submittingOpportunity, setSubmittingOpportunity] = useState(false);
  const [submittingDirectory, setSubmittingDirectory] = useState(false);
  const [expanded, setExpanded] = useState<string | undefined>(initialId);
  useEffect(() => setExpanded(initialId), [initialId]);
  const normalized = search.trim().toLowerCase();
  const items = (result.data?.items ?? result.data?.lessons ?? []).filter(item =>
    [item.title, item.detail, item.phone, section === 'sermons' ? item.body : undefined].some(value => value?.toLowerCase().includes(normalized)),
  );
  if (submittingOpportunity) return <VolunteerProposal user={user} colors={colors} onDone={() => setSubmittingOpportunity(false)} />;
  if (submittingDirectory) return <DirectorySubmission user={user} colors={colors}
    photoUpload={result.data?.photoUpload} onDone={() => setSubmittingDirectory(false)} />;
  if (result.loading && !result.data && section !== 'service-roles') {
    return <>{header}<ActivityIndicator style={styles.contentLoading} color={colors.accent} accessibilityLabel={`Loading ${definition.title}`} /></>;
  }
  return <>
    {header}
    {section === 'service-roles' ? <>
      <Button label={showServiceHistory ? 'Show upcoming assignments' : 'Show past assignments'}
        colors={colors} onPress={() => setShowServiceHistory(!showServiceHistory)} />
      {result.loading ? <ActivityIndicator style={styles.contentLoading} color={colors.accent} accessibilityLabel={`Loading ${definition.title}`} /> : null}
    </> : null}
    {section === 'volunteer' ? <Button label="Submit an opportunity" colors={colors}
      onPress={() => setSubmittingOpportunity(true)} /> : null}
    {section === 'directory' ? <Button label="Submit directory details" colors={colors} primary
      onPress={() => setSubmittingDirectory(true)} /> : null}
    {(section === 'directory' || section === 'sermons') && <TextInput
      accessibilityLabel={section === 'directory' ? 'Search directory' : 'Search sermons'}
      placeholder={section === 'directory' ? 'Search directory' : 'Search sermons'} value={search} onChangeText={setSearch}
      placeholderTextColor={colors.secondary} autoCorrect={false}
      style={[styles.input, { color: colors.text, borderColor: colors.line, backgroundColor: colors.surface }]}
    />}
    {result.error ? <Button label="Try again" colors={colors} onPress={() => void result.reload()} /> : null}
    {!result.loading && !result.error && !items.length ? <Message colors={colors}>{normalized ? 'No matches found.' : 'There’s nothing to show here yet.'}</Message> : null}
    {items.map(item => {
      const body = item.body ?? item.description;
      const date = item.startDate ?? item.dateTime;
      const detail = [date !== undefined ? eventLabel(date, item.allDay, item.dateKey) : null, item.detail, item.location, item.phone]
        .filter(Boolean).join(' · ');
      if (section === 'sermons' && item.youtubeVideoId) {
        const url = 'https://www.youtube.com/watch?v=' + encodeURIComponent(item.youtubeVideoId);
        return <Row key={item.id} title={item.title} detail={detail} colors={colors} role="link" action={() => showLink(url)} />;
      }
      const canExpand = Boolean(section === 'volunteer' || section === 'directory' || body || item.youtubeVideoId || item.pdfUrl);
      return <View key={item.id}>
        <Row title={item.title} detail={detail} colors={colors} action={item.url ? () => showLink(item.url!) : canExpand
          ? () => {
            const next = expanded === item.id ? undefined : item.id;
            setExpanded(next);
            onExpandedChange?.(next);
          } : undefined} />
        {expanded === item.id && canExpand ? <View style={styles.details}>
          {body ? <Message colors={colors}>{body}</Message> : null}
          {item.youtubeVideoId ? <Button label="Watch lesson" colors={colors} onPress={() => showLink('https://www.youtube.com/watch?v=' + encodeURIComponent(item.youtubeVideoId!))} /> : null}
          {section === 'directory' ? <>
            {item.photoURL?.startsWith('https://') ? (
              <Image source={{ uri: item.photoURL }} style={styles.directoryPhoto} accessibilityLabel={item.title + ' family photo'} />
            ) : null}
            {item.detail ? <Button label={'Email ' + item.detail} colors={colors} onPress={() => openEmail(item.detail!)} /> : null}
            {item.phone ? <Button label={'Call ' + item.phone} colors={colors} onPress={() => openPhone(item.phone!)} /> : null}
            {item.address ? <Message colors={colors}>{item.address}</Message> : null}
            {item.family?.length ? <Section title="Family members" colors={colors}>
              {item.family.map((person, index) => <Row key={index} title={person.name}
                detail={[person.relationship, person.birthday].filter(Boolean).join(' · ')} colors={colors} />)}
            </Section> : null}
          </> : null}
          {section === 'volunteer' ? <VolunteerSignUp item={item} user={user} colors={colors} reload={result.reload} /> : null}
          {item.pdfUrl ? <Button label="Open lesson PDF" colors={colors} onPress={() => showLink(item.pdfUrl!)} /> : null}
        </View> : null}
      </View>;
    })}

  </>;
}

const directoryFields = [
  ['firstName', 'First name'], ['lastName', 'Last name'], ['email', 'Email address'],
  ['phoneNumber', 'Phone number'], ['address', 'Mailing address'], ['anniversary', 'Anniversary (YYYY-MM-DD)'],
] as const;
const familyFields = [
  ['firstName', 'First name'], ['lastName', 'Last name'], ['relationship', 'Relationship'], ['birthday', 'Birthday (YYYY-MM-DD)'],
] as const;
type DirectoryFields = Record<typeof directoryFields[number][0], string>;
type FamilyFields = Record<typeof familyFields[number][0], string>;
type PhotoUpload = { cloudName: string; preset: string };

function DirectorySubmission({ user, colors, photoUpload, onDone }: {
  user: User; colors: Palette; photoUpload?: PhotoUpload; onDone: () => void;
}) {
  const [fields, setFields] = useState<DirectoryFields>({
    firstName: '', lastName: '', email: user.email ?? '', phoneNumber: '', address: '', anniversary: '',
  });
  const [family, setFamily] = useState<FamilyFields[]>([]);
  const [photo, setPhoto] = useState<ImagePicker.ImagePickerAsset>();
  const [photoURL, setPhotoURL] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [message, setMessage] = useState('');
  const requestId = useRef<string>(undefined);

  async function choosePhoto() {
    setMessage('');
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
      if (result.canceled) return;
      const chosen = result.assets[0];
      if (chosen.fileSize && chosen.fileSize > 5 * 1024 * 1024) {
        setMessage('Choose a photo under 5 MB.');
        return;
      }
      setPhoto(chosen);
      setPhotoURL('');
    } catch {
      setMessage('We couldn’t open your photo library.');
    }
  }

  async function submit() {
    if (!db || !fields.firstName.trim() || !fields.lastName.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email.trim())) {
      setMessage('Enter your first and last name and a valid email address.');
      return;
    }
    if (family.some(person => !person.firstName.trim() || !person.lastName.trim())) {
      setMessage('Enter a first and last name for each family member, or remove the empty entry.');
      return;
    }
    const dates = [fields.anniversary, ...family.map(person => person.birthday)].filter(Boolean);
    if (dates.some(value => !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value))
      || new Date(value).toISOString().slice(0, 10) !== value)) {
      setMessage('Enter birthdays and anniversaries as YYYY-MM-DD.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      let uploadedPhoto = photoURL;
      if (photo && !uploadedPhoto && photoUpload) {
        const form = new FormData();
        form.append('file', { uri: photo.uri, type: photo.mimeType || 'image/jpeg', name: photo.fileName || 'family-photo.jpg' } as unknown as Blob);
        form.append('upload_preset', photoUpload.preset);
        form.append('folder', 'family-photos/' + user.uid);
        const response = await fetch('https://api.cloudinary.com/v1_1/' + encodeURIComponent(photoUpload.cloudName) + '/image/upload', {
          method: 'POST', body: form,
        });
        if (!response.ok) throw new Error('Photo upload failed.');
        uploadedPhoto = (await response.json()).secure_url;
        if (!uploadedPhoto) throw new Error('Photo upload failed.');
        setPhotoURL(uploadedPhoto);
      }
      requestId.current ??= doc(collection(db, 'directorySubmissions')).id;
      await hubRequest(user, '/api/member/mobile/directory', {
        method: 'POST',
        body: JSON.stringify({ ...fields, familyMembers: family, photoURL: uploadedPhoto, requestId: requestId.current }),
      });
      setSent(true);
    } catch {
      setMessage('We couldn’t confirm your submission. You can retry with the same details.');
    } finally {
      setBusy(false);
    }
  }

  if (sent) return <>
    <BackButton label="Back to the directory" colors={colors} onPress={onDone} />
    <Heading colors={colors}>Directory entry submitted</Heading>
    <Message colors={colors}>Church staff will review your entry before it appears in the directory.</Message>
  </>;

  return <>
    <BackButton label="Back to the directory" colors={colors} disabled={busy} onPress={onDone} />
    <Heading colors={colors}>Submit directory details</Heading>
    <Message colors={colors}>First name, last name, and email are required. Church staff will review your entry.</Message>
    {directoryFields.map(([key, label]) => <MemberField key={key} label={label} value={fields[key]} disabled={busy}
      colors={colors} keyboardType={key === 'email' ? 'email-address' : key === 'phoneNumber' ? 'phone-pad' : 'default'}
      onChange={value => setFields(previous => ({ ...previous, [key]: value }))} />)}
    {family.map((person, index) => <Section key={index} title={`Family member ${index + 1}`} colors={colors}>
      {familyFields.map(([key, label]) => <MemberField key={key} label={label} value={person[key]} disabled={busy}
        colors={colors} onChange={value => setFamily(current => current.map((entry, i) => i === index ? { ...entry, [key]: value } : entry))} />)}
      <Button label={`Remove family member ${index + 1}`} colors={colors} disabled={busy}
        onPress={() => setFamily(current => current.filter((_, i) => i !== index))} />
    </Section>)}
    {family.length < 30 ? <Button label="Add a family member" colors={colors} disabled={busy}
      onPress={() => setFamily(current => [...current, { firstName: '', lastName: '', relationship: '', birthday: '' }])} /> : null}
    {photoUpload ? <Section title="Family photo (optional)" colors={colors}>
      {photo ? <Image source={{ uri: photo.uri }} style={styles.directoryPhoto} accessibilityLabel="Selected family photo" /> : null}
      <Button label={photo ? 'Choose another photo' : 'Choose a photo'} disabled={busy} colors={colors} onPress={() => void choosePhoto()} />
      {photo ? <Button label="Remove photo" disabled={busy} colors={colors} onPress={() => { setPhoto(undefined); setPhotoURL(''); }} /> : null}
    </Section> : null}
    {message ? <Message colors={colors}>{message}</Message> : null}
    <Button label={busy ? 'Submitting…' : 'Submit for review'} primary disabled={busy} colors={colors} onPress={() => void submit()} />
  </>;
}

function MemberField({ label, value, onChange, colors, disabled, keyboardType, secureTextEntry, autoComplete, multiline }: {
  label: string; value: string; onChange: (value: string) => void; colors: Palette; disabled: boolean;
  keyboardType?: KeyboardTypeOptions;
  secureTextEntry?: boolean;
  autoComplete?: 'current-password' | 'new-password';
  multiline?: boolean;
}) {
  const [passwordVisible, setPasswordVisible] = useState(false);
  const visibilityLabel = `${passwordVisible ? 'Hide' : 'Show'} ${label.toLowerCase()}`;
  const input = <TextInput accessibilityLabel={label} value={value} onChangeText={onChange} editable={!disabled}
    keyboardType={keyboardType} autoCapitalize={keyboardType === 'email-address' || secureTextEntry ? 'none' : 'sentences'}
    secureTextEntry={secureTextEntry && !passwordVisible} autoCorrect={secureTextEntry ? false : undefined}
    autoComplete={autoComplete} multiline={multiline}
    style={[styles.input, multiline && styles.multilineField, secureTextEntry && styles.passwordInput,
      { color: colors.text, borderColor: colors.line, backgroundColor: colors.surface }]} />;
  return <View style={styles.field}>
    <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
    {secureTextEntry ? <View style={[styles.passwordField, { borderColor: colors.line, backgroundColor: colors.surface }]}>
      {input}
      <Pressable accessibilityRole="button" accessibilityLabel={visibilityLabel} accessibilityState={{ disabled }}
        disabled={disabled} onPress={() => setPasswordVisible(visible => !visible)}
        style={({ pressed }) => [styles.passwordToggle, pressed && styles.pressed]}>
        <DecorativeIcon name={passwordVisible ? 'eye-off-outline' : 'eye-outline'} color={colors.accent} size={23} />
      </Pressable>
    </View> : input}
  </View>;
}

const opportunityFields = [
  ['title', 'Title'], ['description', 'Description'], ['location', 'Location'],
  ['date', 'Date (YYYY-MM-DD)'], ['time', 'Time (24-hour, HH:MM)'],
  ['capacity', 'Number of volunteers'], ['contactEmail', 'Contact email'], ['contactPhone', 'Contact phone (optional)'],
] as const;
type OpportunityFields = Record<typeof opportunityFields[number][0], string>;

function VolunteerProposal({ user, colors, onDone }: { user: User; colors: Palette; onDone: () => void }) {
  const [form, setForm] = useState<OpportunityFields>({
    title: '', description: '', location: '', date: '', time: '', capacity: '1',
    contactEmail: user.email ?? '', contactPhone: '',
  });
  const requestId = useRef<string>(undefined);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function submit() {
    const date = new Date(form.date.trim() + 'T' + form.time.trim() + ':00');
    const capacity = Number(form.capacity);
    if (!db || !form.title.trim() || !form.description.trim() || !form.location.trim()
      || !/^\d{4}-\d{2}-\d{2}$/.test(form.date.trim()) || !/^\d{2}:\d{2}$/.test(form.time.trim())
      || !Number.isFinite(date.getTime()) || date.getTime() <= Date.now() || !Number.isInteger(capacity)
      || capacity < 1 || capacity > 1000 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contactEmail.trim())) {
      setMessage('Complete the required fields, including a future date, a valid email, and the number of volunteers.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      requestId.current ??= doc(collection(db, 'volunteerOpportunities')).id;
      await hubRequest(user, '/api/member/volunteer-opportunities', {
        method: 'POST',
        body: JSON.stringify({ ...form, action: 'propose', requestId: requestId.current, dateTime: date.getTime(), maxVolunteers: capacity }),
      });
      setSent(true);
    } catch {
      setMessage('We couldn’t confirm your submission. You can retry with the same details.');
    } finally {
      setBusy(false);
    }
  }

  if (sent) return <>
    <BackButton label="Back to opportunities" colors={colors} onPress={onDone} />
    <Heading colors={colors}>Opportunity submitted</Heading>
    <Message colors={colors}>Church staff will review your opportunity before it appears on the list.</Message>
  </>;

  return <>
    <BackButton label="Back to opportunities" colors={colors} disabled={busy} onPress={onDone} />
    <Heading colors={colors}>Submit an opportunity</Heading>
    <Message colors={colors}>Church staff will review your opportunity. Enter the date and time in your phone’s time zone.</Message>
    {opportunityFields.map(([key, label]) => <MemberField key={key} label={label} value={form[key]} disabled={busy}
      colors={colors} multiline={key === 'description'} keyboardType={key === 'contactEmail' ? 'email-address' : key === 'contactPhone' || key === 'capacity' ? 'phone-pad' : 'default'}
      onChange={value => setForm(previous => ({ ...previous, [key]: value }))} />)}
    {message ? <Message colors={colors}>{message}</Message> : null}
    <Button label={busy ? 'Submitting…' : 'Submit for review'} primary disabled={busy} colors={colors} onPress={() => void submit()} />
    <Button label="Cancel" colors={colors} disabled={busy} onPress={onDone} />
  </>;
}

function VolunteerSignUp({ item, user, colors, reload }: {
  item: MemberItem; user: User; colors: Palette; reload: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const signedUp = item.volunteers?.some(person => person.id === user.uid) ?? false;
  const spotsLeft = Math.max(0, (item.maxVolunteers ?? 1) - (item.volunteers?.length ?? item.currentVolunteers ?? 0));

  async function updateSignUp() {
    setBusy(true);
    setMessage('');
    try {
      await hubRequest(user, '/api/member/volunteer-opportunities', {
        method: 'POST',
        body: JSON.stringify({ id: item.id, action: signedUp ? 'leave' : 'join' }),
      });
      await reload();
      setMessage(signedUp ? 'Your volunteer sign-up was removed.' : 'You’re signed up. The opportunity contact can see your name.');
    } catch {
      await reload();
      setMessage('We couldn’t confirm the change. Check your sign-up status and try again.');
    } finally {
      setBusy(false);
    }
  }

  return <>
    <Message colors={colors}>{signedUp ? 'You’re signed up.' : `${spotsLeft} ${spotsLeft === 1 ? 'spot' : 'spots'} available`}</Message>
    {item.contactEmail ? <Button label={'Email ' + item.contactEmail} colors={colors} onPress={() => openEmail(item.contactEmail!)} /> : null}
    {item.contactPhone ? <Button label={'Call ' + item.contactPhone} colors={colors} onPress={() => openPhone(item.contactPhone!)} /> : null}
    {item.volunteers?.length ? <Message colors={colors}>
      Current volunteers: {item.volunteers.map(person => person.name).join(', ')}
    </Message> : null}
    {signedUp || (item.status === 'open' && spotsLeft > 0) ? (
      <Button label={busy ? 'Updating sign-up…' : signedUp ? 'Remove my sign-up' : 'Sign up to help'}
        onPress={() => void updateSignUp()} colors={colors} primary={!signedUp} disabled={busy} />
    ) : null}
    {message ? <Message colors={colors}>{message}</Message> : null}
  </>;
}

const emailPreferences = {
  announcements: 'Announcement emails',
  events: 'Event emails',
  newsletter: 'This Week at Church email',
  prayerRequests: 'Prayer request notifications',
  praiseReports: 'Praise report emails',
  followedPrayerRequests: 'Followed Prayer Request update emails',
};
type EmailPreference = keyof typeof emailPreferences;
type EmailPreferences = Record<EmailPreference, boolean>;
const preferenceKeys = Object.keys(emailPreferences) as EmailPreference[];
type PhoneTopics = { announcements: boolean; followedPrayerRequests: boolean };

function MemberSettings({ user, colors }: { user: User; colors: Palette }) {
  const [preferences, setPreferences] = useState<EmailPreferences>();
  const [phoneTopics, setPhoneTopics] = useState<PhoneTopics>();
  const [emailMessage, setEmailMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [passwordMessage, setPasswordMessage] = useState('');

  const loadPreferences = useCallback(async () => {
    setEmailMessage('');
    setSaving(true);
    try {
      if (!db) throw new Error('Hub unavailable.');
      const profile = (await getDocFromServer(doc(db, 'users', user.uid))).data();
      if (!profile) throw new Error('Profile unavailable.');
      setPreferences(readEmailSubscriptions(profile));
      setPhoneTopics({
        announcements: profile.phoneAlertTopics?.announcements !== false,
        followedPrayerRequests: profile.phoneAlertTopics?.followedPrayerRequests !== false,
      });
    } catch {
      setEmailMessage('We couldn’t load your email preferences.');
    } finally {
      setSaving(false);
    }
  }, [user.uid]);

  useEffect(() => { void loadPreferences(); }, [loadPreferences]);

  async function savePreference(key: EmailPreference, value: boolean) {
    if (!preferences) return;
    setEmailMessage('');
    setSaving(true);
    try {
      const result = await hubRequest<{ emailSubscriptions: EmailPreferences }>(user, '/api/member/email-preferences', {
        method: 'PATCH',
        body: JSON.stringify({ emailSubscriptions: { ...preferences, [key]: value } }),
      });
      setPreferences(result.emailSubscriptions);
      setEmailMessage(value ? 'Email preference turned on.' : 'Email preference turned off.');
    } catch {
      setEmailMessage('We couldn’t save that preference. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  async function savePhoneTopic(key: keyof PhoneTopics, value: boolean) {
    if (!phoneTopics) return;
    setSaving(true);
    setEmailMessage('');
    try {
      const response = await hubRequest<{ phoneAlertTopics: PhoneTopics }>(user, '/api/member/email-preferences', {
        method: 'PATCH',
        body: JSON.stringify({ phoneAlertTopics: { ...phoneTopics, [key]: value } }),
      });
      setPhoneTopics(response.phoneAlertTopics);
      setEmailMessage('Phone alert preference saved.');
    } catch {
      setEmailMessage('We couldn’t save that phone alert preference.');
    } finally {
      setSaving(false);
    }
  }

  function closePasswordForm() {
    setChangingPassword(false);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmation('');
  }

  async function changePassword() {
    if (!user.email || !currentPassword || newPassword.length < 6 || newPassword !== confirmation) {
      setPasswordMessage('Enter your current password and confirm a new password with at least six characters.');
      return;
    }
    setSavingPassword(true);
    setPasswordMessage('');
    try {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, currentPassword));
      await updatePassword(user, newPassword);
      closePasswordForm();
      setPasswordMessage('Your password was updated.');
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? error.code : '';
      setPasswordMessage(code === 'auth/invalid-credential' || code === 'auth/wrong-password'
        ? 'Your current password is incorrect.' : 'We couldn’t change your password. Check your connection and try again.');
    } finally {
      setSavingPassword(false);
    }
  }

  async function sendResetLink() {
    if (!auth || !user.email) return;
    setResetting(true);
    setPasswordMessage('');
    try {
      await sendPasswordResetEmail(auth, user.email);
      setPasswordMessage('Check your email for a password reset link.');
    } catch {
      setPasswordMessage('We couldn’t send a password reset link. Please try again.');
    } finally {
      setResetting(false);
    }
  }

  return <>
    <Heading colors={colors}>Account settings</Heading>
    <Section title="Account access" colors={colors}>
      {user.email ? <Row title="Sign-in email" detail={user.email} colors={colors} /> : null}
      {user.providerData.some(provider => provider.providerId === 'password') ? (
        changingPassword ? <>
          <MemberField label="Current password" value={currentPassword} onChange={setCurrentPassword}
            colors={colors} disabled={savingPassword} secureTextEntry autoComplete="current-password" />
          <MemberField label="New password" value={newPassword} onChange={setNewPassword}
            colors={colors} disabled={savingPassword} secureTextEntry autoComplete="new-password" />
          <MemberField label="Confirm new password" value={confirmation} onChange={setConfirmation}
            colors={colors} disabled={savingPassword} secureTextEntry autoComplete="new-password" />
          <Button label={savingPassword ? 'Saving password…' : 'Save new password'} colors={colors} primary
            disabled={savingPassword} onPress={() => void changePassword()} />
          <Button label="Cancel" colors={colors} disabled={savingPassword}
            onPress={() => { closePasswordForm(); setPasswordMessage(''); }} />
        </> : <>
          <Button label="Change password" colors={colors} disabled={resetting}
            onPress={() => { setPasswordMessage(''); setChangingPassword(true); }} />
          <Button label={resetting ? 'Sending reset link…' : 'Email me a password reset link'} colors={colors}
            disabled={resetting} onPress={() => void sendResetLink()} />
        </>
      ) : null}
      {passwordMessage ? <Message colors={colors}>{passwordMessage}</Message> : null}
    </Section>
    {phoneTopics && <Section title="Phone alert topics" colors={colors}>
      <Message colors={colors}>Turn on Phone alerts in More to receive alerts on this phone.</Message>
      <Toggle label="Announcement alerts" value={phoneTopics.announcements} disabled={saving} colors={colors}
        onChange={value => void savePhoneTopic('announcements', value)} />
      <Toggle label="Followed Prayer Request alerts" value={phoneTopics.followedPrayerRequests} disabled={saving} colors={colors}
        onChange={value => void savePhoneTopic('followedPrayerRequests', value)} />
    </Section>}
    <Section title="Email preferences" colors={colors}>
      {preferences ? preferenceKeys.map(key => <Toggle key={key} label={emailPreferences[key]} colors={colors}
        value={preferences[key]} disabled={saving} onChange={value => void savePreference(key, value)} />)
        : saving ? <Message colors={colors}>Loading email preferences…</Message>
          : <Button label="Retry loading preferences" colors={colors} onPress={() => void loadPreferences()} />}
      {emailMessage ? <Message colors={colors}>{emailMessage}</Message> : null}
    </Section>
  </>;
}

function DecorativeIcon({ name, color, size }: { name: IconName; color: string; size: number }) {
  return <MaterialCommunityIcons name={name} color={color} size={size} accessible={false}
    accessibilityElementsHidden importantForAccessibility="no" />;
}

function HomeSection({ title, actionLabel, actionHint, onPress, colors, children }: {
  title: string; actionLabel?: string; actionHint?: string; onPress: () => void; colors: Palette; children: ReactNode;
}) {
  return <View style={styles.homeSection}>
    <View style={styles.homeSectionHeader}>
      <Text accessibilityRole="header" style={[styles.homeSectionTitle, { color: colors.text }]}>{title}</Text>
      {actionLabel ? (
        <Pressable accessibilityRole="button" accessibilityLabel={actionHint ?? actionLabel}
          onPress={onPress} style={({ pressed }) => [styles.sectionAction, pressed && styles.pressed]}>
          <Text style={[styles.sectionActionText, { color: colors.accent }]}>{actionLabel}</Text>
          <DecorativeIcon name="chevron-right" color={colors.accent} size={17} />
        </Pressable>
      ) : null}
    </View>
    {children}
  </View>;
}

function HomeStatus({ loading, error, empty, emptyMessage, label, retry, colors }: {
  loading: boolean; error: boolean; empty?: boolean; emptyMessage?: string; label: string; retry: () => void; colors: Palette;
}) {
  if (loading) return <View style={styles.loadingRow}>
    <ActivityIndicator color={colors.accent} accessible={false} />
    <Message colors={colors}>Loading {label}…</Message>
  </View>;
  if (error) return <View style={styles.homeStatus}>
    <Message colors={colors}>Couldn’t load {label}.</Message>
    <Button label={`Retry loading ${label}`} onPress={retry} colors={colors} />
  </View>;
  return empty ? <Message colors={colors}>{emptyMessage}</Message> : null;
}

function LessonVideo({ videoId, title, colors }: { videoId: string; title: string; colors: Palette }) {
  const [failed, setFailed] = useState(false);
  const id = extractYouTubeVideoId(videoId);
  if (!id) return <Message colors={colors}>This lesson’s video is unavailable.</Message>;
  const embed = youtubeEmbedUrl(id) + '&playsinline=1';
  const appIdentifier = Constants.expoConfig?.ios?.bundleIdentifier ?? Constants.expoConfig?.android?.package;
  const referrer = appIdentifier ? 'https://' + appIdentifier.toLowerCase() : origin;
  const watchUrl = 'https://www.youtube.com/watch?v=' + encodeURIComponent(id);
  return <>
    {failed ? <Message colors={colors}>The video couldn’t load here.</Message> : (
      <View style={styles.lessonPlayer}>
        <WebView accessibilityLabel={title + ' video'} source={{ uri: embed, headers: referrer ? { Referer: referrer } : {} }}
          originWhitelist={['*']}
          onShouldStartLoadWithRequest={request => {
            if (request.isTopFrame === false) return true;
            try {
              const url = new URL(request.url);
              return url.origin === 'https://www.youtube-nocookie.com' && url.pathname === '/embed/' + id;
            } catch {
              return false;
            }
          }}
          allowsInlineMediaPlayback allowsFullscreenVideo mediaPlaybackRequiresUserAction
          setSupportMultipleWindows={false} scrollEnabled={false}
          mixedContentMode="never" sharedCookiesEnabled={false} thirdPartyCookiesEnabled={false}
          onError={() => setFailed(true)} onHttpError={() => setFailed(true)}
          style={styles.lessonWebView} />
      </View>
    )}
    <Button label="Watch on YouTube" colors={colors} onPress={() => showLink(watchUrl)} />
  </>;
}

function PdfActions({ url, name, cacheKey, colors }: {
  url: string; name: string; cacheKey: string; colors: Palette;
}) {
  const [downloading, setDownloading] = useState(false);
  const [message, setMessage] = useState('');
  const fileName = (name.replace(/[^a-zA-Z0-9._ -]/g, '_').replace(/\.pdf$/i, '').slice(0, 120) || 'Resource') + '.pdf';

  async function download() {
    setDownloading(true);
    setMessage('');
    try {
      if (!url.startsWith('https://') || !await Sharing.isAvailableAsync()) throw new Error('PDF sharing unavailable.');
      const directory = new Directory(Paths.cache, 'resource-pdfs', encodeURIComponent(cacheKey));
      directory.create({ intermediates: true, idempotent: true });
      const file = await File.downloadFileAsync(url, new File(directory, fileName), { idempotent: true });
      await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Save PDF' });
    } catch {
      setMessage('We couldn’t download the PDF. You can still open it.');
    } finally {
      setDownloading(false);
    }
  }

  return <>
    <Button label={downloading ? 'Downloading PDF…' : 'Download PDF'} accessibilityLabel={`Download PDF: ${name}`}
      colors={colors} disabled={downloading} onPress={() => void download()} />
    <Button label="Open PDF" accessibilityLabel={`Open PDF: ${name}`} colors={colors} onPress={() => showLink(url)} />
    {message ? <Message colors={colors}>{message}</Message> : null}
  </>;
}

function LessonResource({ lesson, colors }: { lesson: LeadershipLesson; colors: Palette }) {
  if (!lesson.pdfUrl) return null;
  return <Section title="Lesson resource" colors={colors}>
    <Row title={lesson.pdfFileName || 'Lesson PDF'} colors={colors} />
    <PdfActions url={lesson.pdfUrl} name={lesson.pdfFileName || 'Lesson PDF'} cacheKey={`leadership-${lesson.id}`} colors={colors} />
  </Section>;
}

function FamilyResources({ user, colors }: { user: User; colors: Palette }) {
  const { data, loading, error, reload } = useHubData<{ items: FamilyResource[] }>(user, '/api/family-resources');

  return <>
    <Heading colors={colors}>Family Resources</Heading>
    <Message colors={colors}>Find devotionals, songs, and other resources to use at home.</Message>
    {loading ? <Message colors={colors}>Loading family resources…</Message> : error ? <>
      <Message colors={colors}>We couldn’t load Family Resources.</Message>
      <Button label="Try again" colors={colors} onPress={() => void reload()} />
    </> : !data?.items.length ? (
      <Message colors={colors}>Family resources will appear here when they’re available.</Message>
    ) : groupFamilyResources(data.items).map(group => (
      <Section key={group.id} title={group.label} colors={colors}>
        {group.resources.map(resource => (
          <View key={resource.id} style={{ paddingTop: 8, paddingBottom: 8 }}>
            <Row title={resource.title} detail={resource.description || undefined} colors={colors} />
            {group.pdf ? (
              <PdfActions url={resource.url} name={resource.title} cacheKey={`family-${resource.id}`} colors={colors} />
            ) : (
              <Button label={group.action} accessibilityLabel={`${group.action}: ${resource.title}`} colors={colors}
                onPress={() => showLink(resource.url)} />
            )}
          </View>
        ))}
      </Section>
    ))}
  </>;
}

function LeadershipCourse({ user, colors, lessonId, onSelect }: {
  user: User; colors: Palette; lessonId?: string; onSelect: (lessonId?: string) => void;
}) {
  const result = useHubData<{ lessons: LeadershipLesson[] }>(user, '/api/member/leadership-lessons');
  const lessons = result.data?.lessons ?? [];
  const index = lessons.findIndex(lesson => lesson.id === lessonId);
  const lesson = lessons[index];
  if (result.loading && !result.data) return <>
    <Heading colors={colors}>Leadership Development</Heading>
    <View style={styles.loadingRow}>
      <ActivityIndicator color={colors.accent} accessible={false} />
      <Message colors={colors}>Loading leadership lessons…</Message>
    </View>
  </>;
  if (result.error) return <>
    <Heading colors={colors}>Leadership Development</Heading>
    <Message colors={colors}>We couldn’t load the course.</Message>
    <Button label="Try again" colors={colors} onPress={() => void result.reload()} />
  </>;

  if (lesson) return <>
    <Heading colors={colors}>{lesson.title}</Heading>
    <Message colors={colors}>Lesson {index + 1} of {lessons.length}</Message>
    {lesson.description ? <Message colors={colors}>{lesson.description}</Message> : null}
    <LessonVideo key={lesson.id} videoId={lesson.youtubeVideoId} title={lesson.title} colors={colors} />
    <LessonResource key={lesson.id + ':pdf'} lesson={lesson} colors={colors} />
    {lessons[index - 1] ? <Row title="Previous lesson" detail={lessons[index - 1].title}
      colors={colors} action={() => onSelect(lessons[index - 1].id)} /> : null}
    {lessons[index + 1] ? <Row title="Next lesson" detail={lessons[index + 1].title}
      colors={colors} action={() => onSelect(lessons[index + 1].id)} /> : null}
  </>;

  return <>
    <Heading colors={colors}>Leadership Development</Heading>
    <Message colors={colors}>Work through these lessons in order. Each lesson includes a short video and may also include a PDF resource.</Message>
    {lessonId ? <Message colors={colors}>That lesson is unavailable. Choose another from the course outline.</Message> : null}
    <Section title="Lessons" colors={colors}>
      {lessons.length === 0 ? <Message colors={colors}>Please check back soon for the first leadership lesson.</Message> : null}
      {lessons.map((item, position) => (
        <Pressable key={item.id} accessibilityRole="button" onPress={() => onSelect(item.id)}
          style={({ pressed }) => [
            styles.homeRow, styles.lessonRow, { borderColor: colors.line }, pressed && styles.pressed,
          ]}>
          <View style={[styles.lessonNumber, { backgroundColor: colors.accentSoft }]}>
            <Text style={[styles.dateDay, { color: colors.accent }]}>{position + 1}</Text>
          </View>
          <View style={styles.rowContent}>
            <Text style={[styles.rowTitle, { color: colors.text }]}>{item.title}</Text>
            <Text style={[styles.resourceLabel, { color: colors.secondary }]}>{item.pdfUrl ? 'Video and PDF' : 'Video lesson'}</Text>
            {item.description ? <Text style={[styles.homeDetail, { color: colors.secondary }]}>{item.description}</Text> : null}
          </View>
          <DecorativeIcon name="chevron-right" color={colors.accent} size={20} />
        </Pressable>
      ))}
    </Section>
  </>;
}

const staffReviewQueues = [
  { id: 'members', permission: 'canManageUsers', title: 'Member access', empty: 'No member access requests are waiting.' },
  { id: 'prayer', permission: 'canApprovePrayerRequests', title: 'Prayer and praise', empty: 'No prayer requests or praise reports are waiting.' },
  { id: 'volunteer', permission: 'canManageVolunteerOpportunities', title: 'Volunteer opportunities', empty: 'No volunteer opportunities are waiting.' },
] as const;
type StaffQueue = typeof staffReviewQueues[number];
const staffControls: StaffControls<Palette> = {
  Back: BackButton, Button, Field: MemberField, Message, Row, Section, Toggle,
};

function StaffHome({ user, colors, caps, item, open, back, onContentChanged }: {
  user: User; colors: Palette; caps: ReturnType<typeof getRoleCapabilities>; item?: string; open: (id: string) => void; back: () => void; onContentChanged: () => void;
}) {
  const actions = [
    { id: 'attendance', title: 'Take attendance', allowed: caps.canManageAttendance, Screen: StaffAttendance },
    { id: 'announcement', title: 'Post an announcement', allowed: caps.canManageAnnouncements, Screen: StaffAnnouncement },
    { id: 'email', title: 'Send email', allowed: caps.isAdmin, Screen: StaffEmail },
    { id: 'calendar', title: 'Manage calendar events', allowed: caps.isAdmin || caps.canAssignServiceRoles || caps.canManageVolunteerOpportunities, Screen: StaffCalendar },
  ].filter(action => action.allowed);
  const queues = staffReviewQueues.filter(queue => caps[queue.permission]);
  const action = actions.find(option => option.id === (item === 'calendar-new' ? 'calendar' : item));
  const queue = queues.find(option => option.id === item);

  const arrow = <BackButton label={item ? 'Back to staff tools' : 'Back to More'} colors={colors} onPress={back} />;
  if (action) {
    const Screen = action.Screen;
    return <>
      {action.id !== 'calendar' && arrow}
      <Heading colors={colors}>{action.title}</Heading>
      <Screen key={item} user={user} colors={colors} ui={staffControls} onBack={back} createOnOpen={item === 'calendar-new'} onContentChanged={onContentChanged} />
    </>;
  }
  if (queue) return <>
    {arrow}
    <Heading colors={colors}>{queue.title}</Heading>
    <StaffReviewQueue key={queue.id} queue={queue} user={user} colors={colors} />
  </>;
  if (item === 'life-groups' && caps.canManageLifeGroups) return <>
    <Heading colors={colors}>Life Group rosters</Heading>
    <StaffLifeGroups user={user} colors={colors} ui={staffControls} onBack={back} />
  </>;
  if (item) return <>{arrow}<Message colors={colors}>Your role does not have access to this tool.</Message></>;
  return <>
    {arrow}
    <Heading colors={colors}>Staff tools</Heading>
    {actions.length > 0 && <Section title="Quick actions" colors={colors}>
      {actions.map(option => <Row key={option.id} title={option.id === 'calendar' ? 'Add calendar event' : option.title}
        colors={colors} action={() => open(option.id === 'calendar' ? 'calendar-new' : option.id)} />)}
    </Section>}
    {queues.length > 0 && <Section title="Needs attention" colors={colors}>
      {queues.map(option => <Row key={option.id} title={option.title} colors={colors} action={() => open(option.id)} />)}
    </Section>}
    {actions.some(option => option.id === 'calendar') && <Row title="Calendar events" colors={colors} action={() => open('calendar')} />}
    {caps.canManageLifeGroups && <Row title="Life Group rosters" colors={colors} action={() => open('life-groups')} />}
    <Row title="Open full staff dashboard on the website" colors={colors} role="link" action={() => website('/admin')} />
  </>;
}

type ReviewItem = {
  id: string;
  title: string;
  detail?: string;
  description?: string;
  kind?: string;
  staffOnly?: boolean;
  eventAt?: number;
  capacity?: number;
  contact?: string;
  createdAt: number;
};

function StaffReviewQueue({ queue, user, colors }: { queue: StaffQueue; user: User; colors: Palette }) {
  const path = '/api/admin/mobile/reviews/' + queue.id;
  const { data, loading, error, reload } = useHubData<{ items: ReviewItem[] }>(user, path);
  const [expanded, setExpanded] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  function confirm(item: ReviewItem, status: 'approved' | 'rejected', urgent = false) {
    const approve = status === 'approved';
    const verb = approve ? 'Approve' : 'Reject';
    const explanation = urgent ? 'This will email members who subscribe to prayer requests.'
      : approve && queue.id === 'prayer' && !item.staffOnly ? 'This will publish the post and include it in the next regular prayer and praise email.'
      : !approve && queue.id === 'volunteer' ? 'The submitted opportunity will be permanently removed.'
      : undefined;
    Alert.alert(`${verb} ${item.title}?`, explanation, [
      { text: 'Cancel', style: 'cancel' },
      { text: verb, style: approve ? 'default' : 'destructive', onPress: async () => {
        setSaving(true);
        setMessage('');
        try {
          const response = await hubRequest<{ changed: boolean }>(user, path, {
            method: 'POST', body: JSON.stringify({ id: item.id, status, ...(urgent && { priority: 'Urgent' }) }),
          });
          setExpanded(undefined);
          setMessage(response.changed ? (approve ? 'Approved.' : 'Rejected.') : 'This item has already been reviewed.');
          await reload();
        } catch {
          setMessage('We couldn’t confirm the decision. Check the queue before trying again.');
          await reload();
        } finally {
          setSaving(false);
        }
      } },
    ]);
  }

  if (loading && !data) return <ActivityIndicator color={colors.accent} accessibilityLabel="Loading the review queue" />;
  if (error) return <>
    <Message colors={colors}>We couldn’t load this review queue.</Message>
    <Button label="Try again" colors={colors} onPress={() => void reload()} />
  </>;

  return <>
    {message ? <Message colors={colors}>{message}</Message> : null}
    {data?.items.length ? <View style={[styles.resourceList, { backgroundColor: colors.surface, borderColor: colors.line }]}>
      {data.items.map((item, index) => {
        const open = expanded === item.id;
        const metadata = [item.kind, item.detail, item.createdAt ? prayerDate(item.createdAt) : ''].filter(Boolean).join(' · ');
        return <View key={item.id} style={index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line }}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: open, disabled: saving }} disabled={saving}
            onPress={() => setExpanded(open ? undefined : item.id)}
            style={({ pressed }) => [styles.expandableRow, pressed && styles.pressed]}>
            <View style={styles.expandableRowText}>
              <Text style={[styles.rowTitle, { color: colors.text }]}>{item.title}</Text>
              {metadata ? <Text style={[styles.homeDetail, { color: colors.secondary }]}>{metadata}</Text> : null}
            </View>
            <DecorativeIcon name={open ? 'chevron-up' : 'chevron-down'} color={colors.accent} size={22} />
          </Pressable>
          {open ? <View style={[styles.expandableRowDetails, { backgroundColor: colors.background }]}>
            {item.staffOnly ? <Text style={[styles.homeDetail, { color: colors.secondary }]}>Staff only</Text> : null}
            {item.description ? <Text style={[styles.body, { color: colors.text }]}>{item.description}</Text> : null}
            {item.eventAt ? <Text style={[styles.body, { color: colors.text }]}>{eventLabel(item.eventAt)}</Text> : null}
            {item.capacity !== undefined ? <Text style={[styles.body, { color: colors.text }]}>Volunteer spots: {item.capacity}</Text> : null}
            {item.contact ? <Text style={[styles.body, { color: colors.text }]}>Contact: {item.contact}</Text> : null}
            <Button label={queue.id === 'prayer' && !item.staffOnly ? 'Approve for regular email' : 'Approve'} primary
              colors={colors} disabled={saving} onPress={() => confirm(item, 'approved')} />
            {item.kind === 'Prayer request' && !item.staffOnly ? <Button label="Approve and email now" colors={colors}
              disabled={saving} onPress={() => confirm(item, 'approved', true)} /> : null}
            <Button label="Reject" colors={colors} disabled={saving} onPress={() => confirm(item, 'rejected')} />
          </View> : null}
        </View>;
      })}
    </View> : <Message colors={colors}>{queue.empty}</Message>}
  </>;
}

const walkthrough = [
  { tab: 'Home', title: 'Start with Home', detail: 'Read church announcements, see what’s coming up, and find this week’s bulletin and lesson notes.' },
  { tab: 'Calendar', title: 'Find upcoming events', detail: 'Tap a date to see what’s scheduled. Choose 3 days, Week, Month, or Year to plan ahead.' },
  { tab: 'Prayer Board', title: 'Support one another in prayer', detail: 'Share a prayer request or praise report. Follow a request if you’d like to receive updates.' },
  { tab: 'Resources', title: 'Find church resources', detail: 'Open bulletins, lesson notes, sermons, and the podcast. Look in More for Life Groups, volunteer opportunities, and account settings.' },
] as const;

function MemberWalkthrough({ step, colors, onStep, onClose }: {
  step: number; colors: Palette; onStep: (step: number) => void; onClose: () => void;
}) {
  const page = walkthrough[step];
  const last = step === walkthrough.length - 1;
  return <ScrollView contentContainerStyle={styles.walkthrough}>
    <Button label="Skip walkthrough" onPress={onClose} colors={colors} />
    <View style={[styles.walkthroughCard, { backgroundColor: colors.surface, borderColor: colors.line }]}>
      <View style={[styles.walkthroughIcon, { backgroundColor: colors.accentSoft }]}>
        <DecorativeIcon name={tabIcons[page.tab]} color={colors.accent} size={32} />
      </View>
      <Text style={[styles.label, { color: colors.secondary }]}>Getting started · {step + 1} of {walkthrough.length}</Text>
      <View accessibilityLiveRegion="polite">
        <Heading colors={colors}>{page.title}</Heading>
        <Text style={[styles.body, styles.walkthroughDetail, { color: colors.secondary }]}>{page.detail}</Text>
      </View>
      <Button label={last ? 'Done' : 'Next'} colors={colors} primary onPress={last ? onClose : () => onStep(step + 1)} />
      {step > 0 && <BackButton label="Previous walkthrough step" onPress={() => onStep(step - 1)} colors={colors} />}
    </View>
  </ScrollView>;
}

function MemberApp({ session, colors, onSignOut }: { session: Session; colors: Palette; onSignOut: () => void }) {
  const [tab, setTab] = useState<Tab>('Home');
  const pageScroll = useRef<ScrollViewInstance>(null);
  const prayerBoardActions = useRef<PrayerBoardActions>(null);
  const [refreshingScreen, setRefreshingScreen] = useState<string>();
  const [section, setSection] = useState<MemberSectionSelection>();
  const screen = section ? `${tab}:${section.name}${section.name === 'staff' && section.item ? ':' + section.item : ''}` : tab;
  const canRefresh = !section && tab === 'Prayer Board';
  const [focusedPrayer, setFocusedPrayer] = useState<PrayerNotification>();
  const [calendarSelection, setCalendarSelection] = useState(initialCalendarSelection);
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [updatingAlerts, setUpdatingAlerts] = useState(true);
  const [walkthroughStep, setWalkthroughStep] = useState<number>();
  const [walkthroughChecked, setWalkthroughChecked] = useState(false);
  const openingNotification = useRef(false);
  const offeredPhoneAlerts = useRef(false);
  const confirmingExit = useRef(false);
  const [deletionRequested, setDeletionRequested] = useState(Boolean(session.profile.accountDeletionRequestedAt));
  const [requestingDeletion, setRequestingDeletion] = useState(false);
  const dashboard = useHubData<Dashboard>(session.user, '/api/member/dashboard?view=mobile');
  const media = useHubData<Media>(session.user, '/api/member/dashboard/media');
  const caps = getRoleCapabilities({ role: session.profile.role as UserRole, isAdmin: session.profile.isAdmin || session.profile.role === 'admin' });
  const data = dashboard.data;
  const events = data?.events ?? [];
  const user = session.user;
  const pushResponse = Notifications.useLastNotificationResponse();
  const walkthroughKey = `hub:member-walkthrough:${user.uid}`;

  function openTab(next: Tab) {
    if (next === tab && !section) {
      if (next === 'Prayer Board') prayerBoardActions.current?.returnToList();
      pageScroll.current?.scrollTo({ y: 0, animated: false });
    }
    setSection(undefined);
    setFocusedPrayer(undefined);
    setTab(next);
  }

  useEffect(() => {
    let active = true;
    void phoneAlertsEnabled(user).then(enabled => {
      if (active) setAlertsEnabled(enabled);
    }).catch(() => {}).finally(() => {
      if (active) setUpdatingAlerts(false);
    });
    return () => { active = false; };
  }, [user]);

  useEffect(() => {
    if (!pushResponse) return;
    const alert = pushResponse.notification.request.content.data;
    if (typeof alert?.id !== 'string' || !/^[A-Za-z0-9]{20}$/.test(alert.id)) return;
    if (alert.kind !== 'announcement' && alert.kind !== 'prayer-update') return;
    openingNotification.current = true;
    setWalkthroughStep(undefined);
    const alertId = alert.id;
    if (alert.kind === 'announcement') {
      setFocusedPrayer(undefined);
      setTab('Home');
      setSection({ name: 'announcements', item: alertId, fromList: true });
    } else if (alert.kind === 'prayer-update') {
      const updateId = typeof alert.updateId === 'string' && /^[A-Za-z0-9]{20}$/.test(alert.updateId) ? alert.updateId : undefined;
      setSection(undefined);
      setFocusedPrayer({ requestId: alertId, updateId, notificationId: pushResponse.notification.request.identifier });
      setTab('Prayer Board');
    }
    void Notifications.clearLastNotificationResponseAsync();
  }, [pushResponse]);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(walkthroughKey).then(seen => {
      if (active && !seen && !openingNotification.current) setWalkthroughStep(0);
    }).catch(() => {}).finally(() => {
      if (active) setWalkthroughChecked(true);
    });
    return () => { active = false; };
  }, [walkthroughKey]);

  const closeWalkthrough = useCallback(() => {
    setWalkthroughStep(undefined);
    void AsyncStorage.setItem(walkthroughKey, 'seen').catch(() => {});
  }, [walkthroughKey]);

  const updatePhoneAlerts = useCallback(async (enabled: boolean) => {
    setUpdatingAlerts(true);
    try {
      await (enabled ? enablePhoneAlerts(user) : disablePhoneAlerts(user));
      setAlertsEnabled(enabled);
    } catch (error) {
      Alert.alert('Couldn’t update phone alerts', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setUpdatingAlerts(false);
    }
  }, [user]);

  const walkthroughOpen = walkthroughStep !== undefined;
  useEffect(() => {
    if (!walkthroughChecked || walkthroughOpen || offeredPhoneAlerts.current) return;
    let active = true;
    void shouldOfferPhoneAlerts(user).then(offer => {
      if (!active || !offer) return;
      offeredPhoneAlerts.current = true;
      const choose = (enabled: boolean) => {
        void rememberPhoneAlertOffer(user).catch(() => {});
        if (enabled && active) void updatePhoneAlerts(true);
      };
      Alert.alert('Turn on phone alerts?', 'Get church announcements and updates to Prayer Requests you follow. You can change this under Phone alerts in More.', [
        { text: 'Not now', style: 'cancel', onPress: () => choose(false) },
        { text: 'Turn on alerts', onPress: () => choose(true) },
      ], { cancelable: false });
    }).catch(() => {});
    return () => { active = false; };
  }, [user, updatePhoneAlerts, walkthroughChecked, walkthroughOpen]);

  async function signOutMember() {
    try {
      await disablePhoneAlerts(user);
      onSignOut();
    } catch {
      Alert.alert('Phone alerts are still enabled', 'Connect to the internet to turn them off for this phone, or disable Hub notifications in your phone settings.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign out', onPress: onSignOut },
      ]);
    }
  }

  function requestAccountDeletion() {
    Alert.alert('Request account deletion?', 'Church staff will review your request. You can keep using your account while they review it.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Send request', style: 'destructive', onPress: async () => {
        setRequestingDeletion(true);
        try {
          await hubRequest(session.user, '/api/member/account-deletion', { method: 'POST' });
          setDeletionRequested(true);
        } catch {
          Alert.alert('Couldn’t send your request', 'Please try again.');
        } finally {
          setRequestingDeletion(false);
        }
      } },
    ]);
  }
  const selectLeadershipLesson = useCallback((item?: string) => {
    setSection({ name: 'leadership', item });
    pageScroll.current?.scrollTo({ y: 0, animated: false });
  }, [setSection]);

  const backFromSection = useCallback(() => {
    if (section?.name === 'leadership' && section.item) selectLeadershipLesson();
    else if (section?.name === 'staff' && section.item) setSection({ name: 'staff' });
    else if (section?.name === 'announcements' && section.item && section.fromList) setSection({ name: 'announcements' });
    else setSection(undefined);
  }, [section, selectLeadershipLesson, setSection]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (walkthroughStep !== undefined) {
        if (walkthroughStep > 0) setWalkthroughStep(walkthroughStep - 1);
        else closeWalkthrough();
        return true;
      }
      if (section) {
        backFromSection();
        return true;
      }
      if (tab === 'Prayer Board' && prayerBoardActions.current?.handleBack()) return true;
      if (tab !== 'Home') {
        setTab('Home');
        setFocusedPrayer(undefined);
        return true;
      }
      if (!confirmingExit.current) {
        confirmingExit.current = true;
        const close = () => { confirmingExit.current = false; };
        Alert.alert('Close The Church Commons?', 'You’ll stay signed in.', [
          { text: 'Stay', style: 'cancel', onPress: close },
          { text: 'Close app', onPress: () => { close(); BackHandler.exitApp(); } },
        ], { cancelable: true, onDismiss: close });
      }
      return true;
    });
    return () => subscription.remove();
  }, [section, backFromSection, tab, walkthroughStep, closeWalkthrough]);

  const resources: { label: string; icon: IconName; title?: string; url?: string }[] = [
    { label: 'Latest bulletin', icon: 'file-document-outline', title: data?.bulletin?.title, url: data?.bulletin?.fileUrl },
    { label: 'Latest lesson notes', icon: 'note-text-outline', title: data?.lessonNote?.title, url: data?.lessonNote?.fileUrl },
    { label: 'Latest sermon', icon: 'play-box-outline', title: media.data?.sermon?.title, url: media.data?.sermon?.url },
    { label: 'Latest podcast episode', icon: 'podcast', title: media.data?.podcast?.title, url: media.data?.podcast?.url },
  ];
  const availableResources = resources.filter(resource => resource.url);
  const failedSections = data?.failedSections;
  const retryDashboard = () => void dashboard.reload();
  const legacyPartial = Boolean(data?.partialError && !failedSections);
  const announcements = data?.announcements ?? [];
  const sectionBack = <BackButton
    label={section?.name === 'staff' && section.item ? 'Back to staff tools' : section?.name === 'leadership' && section.item ? 'Back to course outline' : `Back to ${tab}`}
    colors={colors} onPress={backFromSection} />;

  async function refreshCurrentList() {
    const actions = prayerBoardActions.current;
    if (!actions || refreshingScreen === screen) return;
    setRefreshingScreen(screen);
    try {
      await actions.refresh();
    } finally {
      setRefreshingScreen(current => current === screen ? undefined : current);
    }
  }

  if (walkthroughStep !== undefined) return <MemberWalkthrough step={walkthroughStep}
    onStep={setWalkthroughStep} onClose={closeWalkthrough} colors={colors} />;

  return <>
    {section?.name === 'announcements' ? <AnnouncementScreen user={user} colors={colors} itemId={section.item}
      backLabel={section.item && section.fromList ? 'Back to announcements' : `Back to ${tab}`}
      onBack={backFromSection} onOpen={item => setSection({ name: 'announcements', item, fromList: true })} />
      : <ScrollView ref={pageScroll} key={screen} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page}
      refreshControl={canRefresh ? <RefreshControl refreshing={refreshingScreen === screen} onRefresh={() => void refreshCurrentList()}
        tintColor={colors.accent} colors={[colors.accent]} progressBackgroundColor={colors.surface} /> : undefined}>
      {section ? <>
        {section.name !== 'staff' && !(section.name in memberSections) && sectionBack}
        {section.name === 'leadership' ? <LeadershipCourse user={session.user} colors={colors}
          lessonId={section.item} onSelect={selectLeadershipLesson} /> :
          section.name === 'family-resources' ? <FamilyResources user={session.user} colors={colors} /> :
          section.name === 'staff' ? caps.canAccessManageChurch
            ? <StaffHome user={user} colors={colors} caps={caps} item={section.item} back={backFromSection}
              onContentChanged={retryDashboard} open={item => setSection({ name: 'staff', item })} />
            : <>{sectionBack}<Message colors={colors}>Staff access is required.</Message></> :
          section.name === 'settings' ? <MemberSettings user={session.user} colors={colors} /> :
          section.name === 'giving' ? <>
            <Heading colors={colors}>Giving</Heading>
            <Message colors={colors}>Give securely through the church’s giving provider, Tithe.ly.</Message>
            <Button label="Continue to Tithe.ly" primary colors={colors} onPress={() => showLink(GIVING_URL)} />
          </> : section.name === 'life-groups' ? <>
            <Heading colors={colors}>Life Groups</Heading>
            <LifeGroupsView user={session.user} colors={colors} />
          </> : <MemberSectionList section={section.name} user={session.user} colors={colors} initialId={section.item}
            header={<>{sectionBack}<Heading colors={colors}>{memberSections[section.name].title}</Heading></>}
            onExpandedChange={item => setSection({ name: section.name, item })} />}
      </> : <>
      <Heading colors={colors}>{tab}</Heading>
      {tab === 'Home' && <>
        <HomeSection title="Announcements" actionLabel="See all" actionHint="See all announcements"
          onPress={() => setSection({ name: 'announcements' })} colors={colors}>
          {announcements.map((item, index) => (
            <Pressable key={item.id} accessibilityRole="button"
              onPress={() => setSection({ name: 'announcements', item: item.id })}
              style={({ pressed }) => [
                styles.homeRow,
                index === 0 ? [styles.notice, { backgroundColor: colors.notice }] : { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
                pressed && styles.pressed,
              ]}>
              <View style={styles.rowContent}>
                <Text style={[styles.rowTitle, { color: colors.text }]}>{item.title}</Text>
                {index === 0 && item.preview ? (
                  <Text numberOfLines={3} style={[styles.homeDetail, { color: colors.secondary }]}>{item.preview}</Text>
                ) : null}
              </View>
              <DecorativeIcon name="chevron-right" color={colors.accent} size={20} />
            </Pressable>
          ))}
          <HomeStatus loading={dashboard.loading && !data} error={dashboard.error || Boolean(failedSections?.announcements)}
            empty={announcements.length === 0 && !legacyPartial} label="announcements" emptyMessage="No recent announcements"
            retry={retryDashboard} colors={colors} />
        </HomeSection>
        <HomeSection title="Coming up" actionLabel="Full calendar" onPress={() => openTab('Calendar')} colors={colors}>
          {events.map((event, index) => {
            const date = event.allDay && event.dateKey ? new Date(event.dateKey + 'T12:00:00Z') : new Date(event.startDate);
            const dateZone = event.allDay && event.dateKey ? 'UTC' : 'America/Chicago';
            const dateLabel = date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: dateZone });
            const time = event.allDay ? 'All day' : date.toLocaleTimeString('en-US', {
              hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago',
            });
            const detail = [date.toLocaleDateString('en-US', { weekday: 'short', timeZone: dateZone }), time, event.location]
              .filter(Boolean).join(' · ');
            return <View key={event.id + event.startDate} accessible accessibilityLabel={`${event.title}, ${dateLabel}, ${detail}`}
              style={[styles.homeRow, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line }]}>
              <View style={[styles.dateBadge, { backgroundColor: colors.date }]}>
                <Text style={[styles.dateMonth, { color: colors.accent }]}>{date.toLocaleDateString('en-US', { month: 'short', timeZone: dateZone })}</Text>
                <Text style={[styles.dateDay, { color: colors.accent }]}>{date.toLocaleDateString('en-US', { day: 'numeric', timeZone: dateZone })}</Text>
              </View>
              <View style={styles.rowContent}>
                <Text style={[styles.rowTitle, { color: colors.text }]}>{event.title}</Text>
                <Text style={[styles.homeDetail, { color: colors.secondary }]}>{detail}</Text>
              </View>
            </View>;
          })}
          <HomeStatus loading={dashboard.loading && !data} error={dashboard.error || Boolean(failedSections?.events)}
            empty={events.length === 0 && !legacyPartial} label="upcoming events" emptyMessage="No upcoming events"
            retry={retryDashboard} colors={colors} />
        </HomeSection>
      </>}
      {tab === 'Calendar' && <MemberCalendar user={session.user} colors={colors}
        selection={calendarSelection} onChange={setCalendarSelection} />}
      {(tab === 'Home' || tab === 'Resources') && <>
        <HomeSection title="This week’s resources" actionLabel={tab === 'Home' ? 'Browse all' : undefined}
          actionHint="Browse all resources" onPress={() => openTab('Resources')} colors={colors}>
          {availableResources.length ? <View style={[styles.resourceList, { backgroundColor: colors.surface, borderColor: colors.line }]}>
            {availableResources.map(({ label, title, icon, url }, index) => (
              <Pressable key={label} accessibilityRole="link" onPress={() => url && showLink(url)}
                style={({ pressed }) => [
                  styles.homeRow, styles.resourceRow,
                  index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
                  pressed && styles.pressed,
                ]}>
                <View style={[styles.resourceIcon, { backgroundColor: colors.accentSoft }]}>
                  <DecorativeIcon name={icon} color={colors.accent} size={19} />
                </View>
                <View style={styles.rowContent}>
                  <Text style={[styles.resourceLabel, { color: colors.secondary }]}>{label}</Text>
                  {title ? <Text style={[styles.resourceTitle, { color: colors.text }]}>{title}</Text> : null}
                </View>
                <DecorativeIcon name="chevron-right" color={colors.accent} size={19} />
              </Pressable>
            ))}
          </View> : null}
          <HomeStatus loading={dashboard.loading && !data}
            error={dashboard.error || legacyPartial || Boolean(failedSections?.documents)}
            label={legacyPartial ? 'member information' : 'bulletin and lesson notes'} retry={retryDashboard} colors={colors} />
          <HomeStatus loading={media.loading && !media.data} error={media.error} label="sermon and podcast"
            empty={!dashboard.loading && !dashboard.error && !legacyPartial && !failedSections?.documents && availableResources.length === 0}
            emptyMessage="No resources have been posted yet" retry={() => void media.reload()} colors={colors} />
        </HomeSection>
        {tab === 'Resources' && <Section title="Resource library" colors={colors}>
          <Row title="Bulletins" colors={colors} action={() => setSection({ name: 'bulletins' })} />
          <Row title="Lesson notes" colors={colors} action={() => setSection({ name: 'lesson-notes' })} />
          <Row title="Family Resources" detail="Devotionals, songbooks, podcasts, and videos" colors={colors}
            action={() => setSection({ name: 'family-resources' })} />
          {caps.canAccessLeadershipDevelopment && <Row title="Leadership Development" colors={colors} action={() => setSection({ name: 'leadership' })} />}
          {media.data?.podcastShowUrl && <Row title="Podcast on Spotify" colors={colors} action={() => showLink(media.data!.podcastShowUrl)} />}
          <Row title="Sermons" colors={colors} action={() => setSection({ name: 'sermons' })} />
        </Section>}
      </>}
      {tab === 'Prayer Board' && <PrayerBoard key={focusedPrayer?.notificationId ?? 'prayer-board'} notification={focusedPrayer}
        user={session.user} colors={colors} administrator={caps.isAdmin} actionsRef={prayerBoardActions}
        scrollToUpdate={offset => pageScroll.current?.scrollTo({ y: offset, animated: false })} />}
      {tab === 'More' && <>
        <Section title="Church life" colors={colors}>
          {caps.canAccessDirectory && <Row title="Directory" colors={colors} action={() => showLink(DIRECTORY_URL)} />}
          <Row title="Life Groups" colors={colors} action={() => setSection({ name: 'life-groups' })} />
          <Row title="Volunteer opportunities" colors={colors} action={() => setSection({ name: 'volunteer' })} />
          <Row title="Service roles" colors={colors} action={() => setSection({ name: 'service-roles' })} />
          <Row title="Giving" colors={colors} action={() => setSection({ name: 'giving' })} />
          {caps.canAccessManageChurch && <Row title="Staff tools" colors={colors} action={() => setSection({ name: 'staff' })} />}
        </Section>
        <Section title="Your account" colors={colors}>
          <Toggle label="Phone alerts" value={alertsEnabled} onChange={value => void updatePhoneAlerts(value)} colors={colors} disabled={updatingAlerts} />
          <Message colors={colors}>Receive announcements and updates to prayer requests you follow.</Message>
          <Row title="Account settings" colors={colors} action={() => setSection({ name: 'settings' })} />
          <Row title="Privacy policy" colors={colors} action={() => website(CHURCH_COMMONS_PRIVACY_PATH)} />
          {deletionRequested ? <Row title="Account deletion requested" detail="Church staff will review your request." colors={colors} />
            : <Button label={requestingDeletion ? 'Sending request…' : 'Request account deletion'} colors={colors} disabled={requestingDeletion} onPress={requestAccountDeletion} />}
          <Button label="Sign out" colors={colors} onPress={() => void signOutMember()} />
        </Section>
        <Section title="Help and sharing" colors={colors}>
          <Row title="App walkthrough" colors={colors} action={() => setWalkthroughStep(0)} />
          <Row title="Share app" colors={colors} action={shareApp} />
          <Row title="Send app feedback" colors={colors}
            action={() => openEmail(CHURCH_COMMONS_SUPPORT_EMAIL, 'The Church Commons app feedback')} />
        </Section>
      </>}
      </>}
    </ScrollView>}
    <View accessibilityRole="tablist" style={[styles.tabBar, { backgroundColor: colors.surface, borderColor: colors.line }]}>
      {tabs.map(name => {
        const label = name === 'Prayer Board' ? 'Prayer' : name;
        return <Pressable key={name} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: tab === name }}
          onPress={() => openTab(name)} style={({ pressed }) => [styles.tab, pressed && styles.pressed]}>
          <View style={[styles.tabIcon, tab === name && { backgroundColor: colors.accentSoft }]}>
            <DecorativeIcon name={tabIcons[name]} color={tab === name ? colors.accent : colors.secondary} size={23} />
          </View>
          <Text style={[styles.tabText, { color: tab === name ? colors.accent : colors.text }]}>{label}</Text>
        </Pressable>;
      })}
    </View>
  </>;
}

function ConfiguredApp({ colors, firebaseAuth, firestore }: { colors: Palette; firebaseAuth: Auth; firestore: Firestore }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState('');
  useEffect(() => {
    let version = 0;
    const unsubscribe = onAuthStateChanged(firebaseAuth, async user => {
      const current = ++version;
      setSession(null);
      if (user) {
        setFeedback('');
        try {
          const profile = (await getDocFromServer(doc(firestore, 'users', user.uid))).data() as Profile | undefined;
          if (version !== current) return;
          if (profile?.approvalStatus === 'approved' && !profile.disabled) {
            setSession({ user, profile });
          } else if (profile) {
            setFeedback(profile.disabled || profile.approvalStatus === 'rejected'
              ? 'Member access is unavailable. Contact the church office if you need help.'
              : 'Your member access request is waiting for approval.');
          } else {
            setFeedback('Your member access hasn’t been approved. Contact the church office if you need help.');
          }
        } catch {
          if (version === current) setFeedback('We couldn’t verify member access. Check your connection and sign in again.');
        }
      }
      if (version === current) setLoading(false);
    });
    return () => { version += 1; unsubscribe(); };
  }, [firebaseAuth, firestore]);

  if (loading) return <View style={styles.center}><ActivityIndicator color={colors.accent} accessibilityLabel="Checking member access" /></View>;
  return session ? <MemberApp key={session.user.uid} session={session} colors={colors} onSignOut={() => {
    void signOut(firebaseAuth).catch(() => Alert.alert('Couldn’t sign out', 'Please try again.'));
  }} /> : <SignIn colors={colors} firebaseAuth={firebaseAuth} firestore={firestore} feedback={feedback} />;
}

export default function App() {
  const dark = useColorScheme() === 'dark';
  const colors = dark ? palettes.dark : palettes.light;
  return <SafeAreaProvider>
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.background }]}>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
      {auth && db ? <ConfiguredApp colors={colors} firebaseAuth={auth} firestore={db} />
        : <View style={styles.page}>
          <Heading colors={colors}>The Church Commons</Heading>
          <Message colors={colors}>This build needs a Hub connection before members can sign in.</Message>
        </View>}
    </SafeAreaView>
  </SafeAreaProvider>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  signIn: { padding: 20, paddingTop: 36, gap: 12, width: '100%', maxWidth: 520, alignSelf: 'center' },
  logo: { width: 64, height: 64 },
  page: { padding: 20, paddingBottom: 32, gap: 18, width: '100%', maxWidth: 720, alignSelf: 'center' },
  heading: { textAlign: 'left', fontSize: 34, fontWeight: '700', letterSpacing: -0.65 },
  sectionTitle: { textAlign: 'left', fontSize: 22, fontWeight: '700', marginBottom: 8 },
  section: { marginTop: 3 },
  field: { gap: 6, marginTop: 4 },
  label: { textAlign: 'left', fontSize: 16, fontWeight: '600' },
  input: { textAlign: 'left', minHeight: 52, fontSize: 17, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10 },
  passwordField: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12 },
  passwordInput: { flex: 1, minWidth: 0, borderWidth: 0 },
  passwordToggle: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  walkthrough: { width: '100%', maxWidth: 560, alignSelf: 'center', padding: 20, gap: 12 },
  walkthroughCard: { borderWidth: 1, borderRadius: 18, padding: 20, gap: 16 },
  walkthroughIcon: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center', borderRadius: 16 },
  walkthroughDetail: { marginTop: 10 },
  body: { textAlign: 'left', fontSize: 16, lineHeight: 23 },
  button: { minHeight: 48, minWidth: 48, maxWidth: '100%', borderRadius: 12, justifyContent: 'center', paddingVertical: 8 },
  backButton: { width: 48, height: 48, borderRadius: 12, alignSelf: 'flex-start', alignItems: 'center', justifyContent: 'center' },
  announcementHeading: { gap: 6 },
  announcementBody: { textAlign: 'left', fontSize: 17, lineHeight: 27 },
  centeredButton: { alignItems: 'center', paddingHorizontal: 12 },
  textButton: { alignItems: 'flex-start' },
  buttonText: { fontSize: 16, fontWeight: '600', textAlign: 'left' },
  centeredText: { textAlign: 'center' },
  row: { borderBottomWidth: StyleSheet.hairlineWidth, minHeight: 52, paddingVertical: 12, gap: 3 },
  rowTitle: { textAlign: 'left', fontSize: 17, fontWeight: '600' },
  details: { paddingVertical: 12, gap: 8 },
  prayerBoardContent: { gap: 18 },
  prayer: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  prayerContent: { padding: 20, gap: 14 },
  prayerHeading: { gap: 5 },
  prayerTitle: { textAlign: 'left', fontSize: 21, lineHeight: 27, fontWeight: '700' },
  prayerMetadata: { textAlign: 'left', fontSize: 14, lineHeight: 20 },
  prayerReading: { gap: 2 },
  prayerTextMeasurement: { position: 'absolute', top: 0, left: 0, right: 0, opacity: 0 },
  prayerBody: { textAlign: 'left', fontSize: 17, lineHeight: 26 },
  prayerActions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 8 },
  prayerUpdates: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 20, paddingVertical: 8, gap: 4 },
  prayerUpdatesHeading: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: 8 },
  prayerUpdatesTitle: { flexShrink: 1, fontSize: 17, lineHeight: 23, fontWeight: '700' },
  prayerUpdate: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 14, gap: 6 },
  prayerEditor: { paddingVertical: 12, gap: 10 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16 },
  toggle: { flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 12 },
  tabBar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth },
  tab: { flex: 1, minHeight: 59, alignItems: 'center', paddingHorizontal: 3, paddingVertical: 6, gap: 3 },
  tabIcon: { width: 40, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  tabText: { fontSize: 12, fontWeight: '600', textAlign: 'center' },
  homeSection: { gap: 3 },
  homeSectionHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12 },
  homeSectionTitle: { textAlign: 'left', flexShrink: 1, fontSize: 22, fontWeight: '700', letterSpacing: -0.35 },
  sectionAction: { minHeight: 48, flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 2 },
  sectionActionText: { textAlign: 'left', flexShrink: 1, fontSize: 14, fontWeight: '700' },
  homeRow: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9 },
  rowContent: { flex: 1, minWidth: 0, gap: 3 },
  notice: { paddingHorizontal: 14, paddingVertical: 14, borderRadius: 16 },
  pressed: { opacity: 0.7 },
  dateBadge: { minWidth: 50, maxWidth: '35%', alignItems: 'center', borderRadius: 10, paddingVertical: 5, paddingHorizontal: 7 },
  dateMonth: { textTransform: 'uppercase', fontSize: 12, fontWeight: '700', textAlign: 'center' },
  dateDay: { fontSize: 20, fontWeight: '700', fontVariant: ['tabular-nums'], textAlign: 'center' },
  homeDetail: { textAlign: 'left', fontSize: 15, lineHeight: 21 },
  resourceList: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 15, overflow: 'hidden' },
  expandableRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  expandableRowText: { flex: 1, minWidth: 0, gap: 4 },
  lifeGroupName: { textAlign: 'left', fontSize: 18, lineHeight: 24, fontWeight: '700' },
  expandableRowDetails: { padding: 16, gap: 14 },
  lifeGroupHousehold: { gap: 4 },
  resourceRow: { paddingHorizontal: 12 },
  lessonRow: { alignItems: 'flex-start', borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 14 },
  lessonNumber: { minWidth: 38, minHeight: 38, paddingHorizontal: 5, borderRadius: 9, justifyContent: 'center' },
  lessonPlayer: { width: '100%', maxWidth: 420, aspectRatio: 9 / 16, borderRadius: 14, overflow: 'hidden', backgroundColor: '#000000' },
  lessonWebView: { flex: 1, backgroundColor: '#000000' },
  multilineField: { minHeight: 110, textAlignVertical: 'top' },
  directoryPhoto: { width: 116, height: 116, borderRadius: 12, marginTop: 10 },
  resourceIcon: { width: 34, height: 34, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  resourceLabel: { textAlign: 'left', fontSize: 13, fontWeight: '500' },
  resourceTitle: { textAlign: 'left', fontSize: 16, fontWeight: '600' },
  contentLoading: { alignSelf: 'flex-start' },
  loadingRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, minHeight: 48 },
  homeStatus: { paddingTop: 7, alignItems: 'flex-start' },
});
